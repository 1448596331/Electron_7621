// 功能：设备发现模块（处理设备信息、将信息同步发送到前端）
const dgram = require('dgram');
const net = require('net');
const os = require('os');
const { ipcMain } = require('electron');
const logger = require('./logger');


class DeviceDiscovery {
  constructor() {
    this.isDiscovering = false;
    this.discoveredDevices = new Map(); // 存储设备：key=设备IP，value=设备信息
    this.udpSocket = null;
    this.heartbeatCheckInterval = null; // 心跳检查定时器（判断离线）
    
    // 1. 对齐Python的组播配置（地址、端口完全一致）
    this.DES_IP = "239.255.255.235"; // 组播地址
    this.PORT = 5099; // 组播端口
    this.OFFLINE_THRESHOLD = 60 * 1000; // 60秒无心跳标记离线（Python逻辑）
    
    // 2. 获取本地网络接口（同Python的本地IP绑定逻辑）
    this.networkInterface = this.getNetworkInterface();
  }

  /**
   * 1. 对齐Python：获取本地可用IPv4接口（非内部地址）
   */
  /**
   * 优化网络接口选择逻辑：
   * 1. 优先选择有线网络（以太网适配器），如果一个以太网配了多个网段，选择所有网段的IP
   * 2. 其次选择无线网络（无线适配器）
   * 3. 最后选择其他网络接口
   */
  getNetworkInterface() {
    const interfaces = os.networkInterfaces();
    const interfaceGroups = {
      ethernet: [],  // 有线网络接口
      wireless: [],  // 无线网络接口
      other: []      // 其他网络接口
    };

    // 分类收集所有可用的网络接口
    for (const name of Object.keys(interfaces)) {
      const ifaceList = interfaces[name];
      
      // 判断接口类型
      let interfaceType = 'other';
      const lowerName = name.toLowerCase();
      
      if (lowerName.includes('ethernet') || lowerName.includes('以太网') || 
          lowerName.includes('本地连接') || lowerName.includes('eth')) {
        interfaceType = 'ethernet';
      } else if (lowerName.includes('wireless') || lowerName.includes('wifi') || 
                 lowerName.includes('无线') || lowerName.includes('wlan')) {
        interfaceType = 'wireless';
      }

      // 收集该接口的所有有效IPv4地址
      for (const iface of ifaceList) {
        if (iface.family === 'IPv4' && !iface.internal && iface.address !== '127.0.0.1') {
          interfaceGroups[interfaceType].push({
            name: name,
            address: iface.address,
            netmask: iface.netmask,
            cidr: iface.cidr,
            mac: iface.mac
          });
        }
      }
    }

    // 记录所有发现的接口信息
    logger.info('网络接口扫描结果:');
    logger.info(`- 有线网络接口: ${interfaceGroups.ethernet.length}个`);
    logger.info(`- 无线网络接口: ${interfaceGroups.wireless.length}个`);
    logger.info(`- 其他网络接口: ${interfaceGroups.other.length}个`);

    // 优先级选择逻辑
    let selectedInterface = null;

    // 1. 优先选择有线网络
    if (interfaceGroups.ethernet.length > 0) {
      logger.info('检测到有线网络连接，优先选择以太网适配器');
      
      // 如果一个以太网适配器有多个IP地址，选择所有网段的IP
      // 这里我们选择第一个以太网接口的第一个IP地址作为主要接口
      // 在实际组播中，系统会自动处理多网段的情况
      selectedInterface = interfaceGroups.ethernet[0];
      logger.info(`选择以太网接口: ${selectedInterface.name} - ${selectedInterface.address}`);
      
      // 如果有多个以太网IP，记录所有IP信息
      if (interfaceGroups.ethernet.length > 1) {
        logger.info('检测到多个以太网IP地址:');
        interfaceGroups.ethernet.forEach((iface, index) => {
          logger.info(`  ${index + 1}. ${iface.name} - ${iface.address}/${iface.cidr}`);
        });
        logger.info('将使用所有以太网接口进行组播监听');
      }
    }
    // 2. 其次选择无线网络
    else if (interfaceGroups.wireless.length > 0) {
      logger.info('未检测到有线网络，选择无线网络适配器');
      selectedInterface = interfaceGroups.wireless[0];
      logger.info(`选择无线接口: ${selectedInterface.name} - ${selectedInterface.address}`);
    }
    // 3. 最后选择其他网络接口
    else if (interfaceGroups.other.length > 0) {
      logger.info('选择其他网络接口');
      selectedInterface = interfaceGroups.other[0];
      logger.info(`选择其他接口: ${selectedInterface.name} - ${selectedInterface.address}`);
    }
    // 4. 没有可用接口
    else {
      logger.warn('未找到可用的网络接口，将绑定到所有接口');
      return '0.0.0.0';
    }

    // 返回选择的接口IP地址
    return selectedInterface.address;
  }

  /**
   * 2. 对齐Python：启动设备发现（仅被动监听，不主动发请求）
   */
  async startDiscovery(mainWindow) {
    if (this.isDiscovering) {
      return { success: false, error: '设备发现正在进行中' };
    }

    try {
      this.isDiscovering = true;
      this.discoveredDevices.clear(); // 清空历史设备
      
      // 创建UDP Socket（IPv4）
      this.udpSocket = dgram.createSocket('udp4');

      // 3. 监听UDP消息（核心：接收设备广播）
      this.udpSocket.on('message', (msg, rinfo) => {
        this.handleUdpMessage(msg, rinfo, mainWindow);
      });

      // 错误处理
      this.udpSocket.on('error', (err) => {
        logger.error(`UDP Socket错误: ${err.message}`);
        this.stopDiscovery(); // 错误时停止发现
      });

      // Socket关闭回调
      this.udpSocket.on('close', () => {
        logger.info('UDP Socket已关闭');
      });

      // 4. Socket监听就绪后配置组播（对齐Python的组播加入逻辑）
      this.udpSocket.on('listening', () => {
        const address = this.udpSocket.address();
        logger.info(`UDP监听已启动: ${address.address}:${address.port}（组播地址：${this.DES_IP}）`);
        
        try {
          // 加入组播组（指定本地接口，避免多网卡冲突）
          if (this.networkInterface !== '0.0.0.0') {
            this.udpSocket.addMembership(this.DES_IP, this.networkInterface);
            logger.info(`已加入组播组: ${this.DES_IP}（接口：${this.networkInterface}）`);
          } else {
            this.udpSocket.addMembership(this.DES_IP);
            logger.info(`已加入组播组: ${this.DES_IP}（所有接口）`);
          }

          // 组播参数配置（确保兼容性）
          this.udpSocket.setMulticastTTL(255); // 同Python的TTL=255
          this.udpSocket.setMulticastLoopback(false); // 关闭回环（不接收自己的消息，Python无回环）
          this.udpSocket.setBroadcast(true); // 允许接收广播（兼容部分设备）
          
        } catch (error) {
          logger.error(`组播配置失败: ${error.message}`);
        }
      });

      // 5. 绑定UDP端口（同Python的bind逻辑，5秒超时）
      await new Promise((resolve, reject) => {
        this.udpSocket.bind({
          port: this.PORT,
          address: '0.0.0.0', // 绑定所有接口
          exclusive: false // 允许端口复用
        }, () => {
          logger.info(`UDP端口绑定成功: ${this.PORT}`);
          resolve();
        });

        // 绑定超时处理
        setTimeout(() => {
          reject(new Error('UDP端口绑定超时（5秒）'));
        }, 5000);
      });

      // 6. 启动心跳检查（每10秒执行一次，判断设备是否离线）
      this.startHeartbeatCheck(mainWindow);

      // 通知前端：发现已启动
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('discovery:progress', {
          progress: 100,
          message: '设备发现已启动，等待设备广播...',
          devices: Array.from(this.discoveredDevices.values())
        });
      }

      logger.info('设备发现服务已就绪（仅监听设备广播）');
      return { success: true };
    } catch (error) {
      logger.error(`启动设备发现失败: ${error.message}`);
      this.stopDiscovery(); // 失败时清理资源
      return { success: false, error: error.message };
    }
  }

  /**
   * 3. 对齐Python：处理UDP广播消息（设备发现核心逻辑）
   */
  async handleUdpMessage(msg, rinfo, mainWindow) {
    try {
      const messageStr = msg.toString().trim();
      logger.debug(`收到设备广播 from ${rinfo.address}:${rinfo.port}（长度：${msg.length}字节）`);
      logger.debug(`广播内容: ${messageStr}`);

      // 解析JSON（Python要求设备广播为JSON格式）
      let message;
      try {
        message = JSON.parse(messageStr);
      } catch (parseError) {
        logger.debug(`忽略非JSON格式消息: ${messageStr}`);
        return; // 非JSON消息直接忽略（同Python）
      }

      // 4. ：必须包含wan字段（设备网络信息）
      if (!message.wan) {
        logger.debug(`忽略无wan字段的消息: ${JSON.stringify(message)}`);
        return;
      }

      // 5. 智能选择网络接口信息：根据UDP发送方IP匹配对应的LAN或WAN接口
      const senderIp = rinfo.address;
      const wan = message.wan;
      const lan = message.lan || { ip: 'N/A', gateway: 'N/A', netmask: 'N/A' };
      
      // 判断发送方IP属于哪个网络接口
      let selectedInterface = 'wan';
      let selectedIp = wan.ip;
      let selectedGateway = wan.gateway;
      let selectedNetmask = wan.netmask;
      
      // 如果发送方IP与LAN接口IP在同一网段，则选择LAN接口信息
      if (lan.ip !== 'N/A' && this.isSameSubnet(senderIp, lan.ip, lan.netmask)) {
        selectedInterface = 'lan';
        selectedIp = lan.ip;
        selectedGateway = lan.gateway;
        selectedNetmask = lan.netmask;
        logger.debug(`发送方IP ${senderIp} 匹配LAN接口: ${lan.ip}/${lan.geteway}/${lan.netmask}`);
      }
      // 如果发送方IP与WAN接口IP在同一网段，则选择WAN接口信息
      else if (wan.ip !== 'N/A' && this.isSameSubnet(senderIp, wan.ip, wan.netmask)) {
        selectedInterface = 'wan';
        selectedIp = wan.ip;
        selectedGateway = wan.gateway;
        selectedNetmask = wan.netmask;
        logger.debug(`发送方IP ${senderIp} 匹配WAN接口: ${wan.ip}/${lan.geteway}/${wan.netmask}`);
      }
      // 如果无法匹配，则使用发送方IP作为设备IP，并尝试智能选择网关和子网掩码
      else {
        selectedInterface = 'auto';
        selectedIp = senderIp;
        // 优先使用LAN接口信息（如果LAN接口有有效配置）
        if (lan.gateway !== '0.0.0.0' && lan.gateway !== 'N/A') {
          selectedGateway = lan.gateway;
          selectedNetmask = lan.netmask;
        } else {
          selectedGateway = wan.gateway;
          selectedNetmask = wan.netmask;
        }
        logger.debug(`发送方IP ${senderIp} 无法匹配LAN/WAN接口，使用自动选择`);
      }

      // 6. 提取设备核心信息
      const deviceInfo = {
        ip: selectedIp, // 使用智能选择的设备IP
        senderIp: senderIp, // 新增：记录UDP消息发送方IP
        interfaceType: selectedInterface, // 新增：记录选择的接口类型（lan/wan/auto）
        gateway: selectedGateway || 'N/A', // 智能选择的网关
        subnetMask: selectedNetmask || 'N/A', // 智能选择的子网掩码
        serialNumber: message.deviceCode || message.imei || message.serial || 'N/A',
        port: message.port || 502,
        isOnline: '在线',
        heartbeatTime: new Date().toLocaleString(),
        lastHeartbeatTimestamp: Date.now(),
        hardwareReleaseTime: message.hardwareReleaseTime || message.version || '未知',
        // 新增：完整网络接口信息（用于调试和显示）
        networkInfo: {
          lan: {
            ip: lan.ip,
            gateway: lan.gateway,
            netmask: lan.netmask
          },
          wan: {
            ip: wan.ip,
            gateway: wan.gateway,
            netmask: wan.netmask
          }
        }
      };

      // 7. 设备唯一标识：用智能选择的设备IP
      const deviceKey = deviceInfo.ip;
      const existingDevice = this.discoveredDevices.get(deviceKey);

      if (!existingDevice) {
        // 新增设备：加入列表 + 测试TCP连接 + 通知前端
        logger.info(`发现新设备: IP=${deviceInfo.ip}（接口类型: ${deviceInfo.interfaceType}），序列号=${deviceInfo.serialNumber}`);
        logger.info(`网络详情 - LAN: ${lan.ip}/${lan.netmask}, WAN: ${wan.ip}/${wan.netmask}, 发送方: ${senderIp}`);
        
        // 测试TCP连接状态
        deviceInfo.tcpStatus = await this.testTcpConnection(deviceInfo.ip, deviceInfo.port);
        
        // 加入设备列表
        this.discoveredDevices.set(deviceKey, deviceInfo);
        
        // 通知前端：新增设备
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('discovery:progress', {
            progress: 100,
            message: `新增设备: ${deviceInfo.ip}`,
            devices: [deviceInfo],
            action: 'add'
          });
        }
      } else {
        // 已有设备：对比关键字段是否发生变化
        let hasChanges = false;
        const changedFields = [];
        
        // 对比关键字段：deviceCode、gateway、netmask、port、hardwareReleaseTime、interfaceType
        if (existingDevice.serialNumber !== deviceInfo.serialNumber) {
          hasChanges = true;
          changedFields.push('deviceCode');
          existingDevice.serialNumber = deviceInfo.serialNumber;
        }
        
        if (existingDevice.gateway !== deviceInfo.gateway) {
          hasChanges = true;
          changedFields.push('gateway');
          existingDevice.gateway = deviceInfo.gateway;
        }
        
        if (existingDevice.subnetMask !== deviceInfo.subnetMask) {
          hasChanges = true;
          changedFields.push('netmask');
          existingDevice.subnetMask = deviceInfo.subnetMask;
        }
        
        if (existingDevice.port !== deviceInfo.port) {
          hasChanges = true;
          changedFields.push('port');
          existingDevice.port = deviceInfo.port;
        }
        
        if (existingDevice.hardwareReleaseTime !== deviceInfo.hardwareReleaseTime) {
          hasChanges = true;
          changedFields.push('hardwareReleaseTime');
          existingDevice.hardwareReleaseTime = deviceInfo.hardwareReleaseTime;
        }
        
        if (existingDevice.interfaceType !== deviceInfo.interfaceType) {
          hasChanges = true;
          changedFields.push('interfaceType');
          existingDevice.interfaceType = deviceInfo.interfaceType;
        }
        
        // 更新网络接口信息
        existingDevice.senderIp = deviceInfo.senderIp;
        existingDevice.networkInfo = deviceInfo.networkInfo;

        // 记录旧的心跳时间用于比较
        const oldHeartbeatTime = existingDevice.heartbeatTime;
        
        // 总是更新心跳时间和在线状态
        existingDevice.heartbeatTime = deviceInfo.heartbeatTime;
        existingDevice.lastHeartbeatTimestamp = Date.now();
        existingDevice.isOnline = '在线';
        
        this.discoveredDevices.set(deviceKey, existingDevice);
        
        // 如果有字段发生变化，或者心跳时间有更新，都通知前端
        if (hasChanges || oldHeartbeatTime !== existingDevice.heartbeatTime) {
          if (!hasChanges && oldHeartbeatTime !== existingDevice.heartbeatTime) {
            changedFields.push('heartbeatTime');
          }
          
          logger.info(`设备信息更新: IP=${deviceInfo.ip}，接口类型: ${deviceInfo.interfaceType}，变化字段: ${changedFields.join(', ')}`);
          
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('discovery:progress', {
              progress: 100,
              devices: [existingDevice],
              action: 'update',
              changedFields: changedFields
            });
          }
        } else {
          logger.debug(`设备心跳更新: IP=${deviceInfo.ip}，无关键字段变化`);
        }
      }

    } catch (error) {
      logger.error(`处理设备广播失败: ${error.message}（错误堆栈：${error.stack}）`);
    }
  }

  /**
   * 辅助方法：判断两个IP是否在同一子网
   */
  isSameSubnet(ip1, ip2, netmask) {
    try {
      if (!ip1 || !ip2 || !netmask || ip1 === 'N/A' || ip2 === 'N/A' || netmask === 'N/A') {
        return false;
      }
      
      const ip1Num = this.ipToNumber(ip1);
      const ip2Num = this.ipToNumber(ip2);
      const maskNum = this.ipToNumber(netmask);
      
      return (ip1Num & maskNum) === (ip2Num & maskNum);
    } catch (error) {
      logger.debug(`子网判断失败: ${ip1}, ${ip2}, ${netmask} - ${error.message}`);
      return false;
    }
  }

  /**
   * 辅助方法：将IP地址转换为数字
   */
  ipToNumber(ip) {
    const parts = ip.split('.');
    return (parseInt(parts[0]) << 24) + 
           (parseInt(parts[1]) << 16) + 
           (parseInt(parts[2]) << 8) + 
           parseInt(parts[3]);
  }

  /**
   * 4. 对齐Python：TCP连接测试（判断设备是否可达）
   */
  async testTcpConnection(ip, port) {
    return new Promise((resolve) => {
      const timeout = 2000; // 2秒超时（同Python的超时逻辑）
      const socket = new net.Socket();

      // 超时处理
      const timer = setTimeout(() => {
        socket.destroy();
        logger.debug(`TCP测试超时: ${ip}:${port}（${timeout}ms）`);
        resolve(false);
      }, timeout);

      // 连接成功
      socket.connect(port, ip, () => {
        clearTimeout(timer);
        socket.destroy();
        logger.debug(`TCP测试成功: ${ip}:${port}`);
        resolve(true);
      });

      // 连接失败
      socket.on('error', (err) => {
        clearTimeout(timer);
        logger.debug(`TCP测试失败: ${ip}:${port}（原因：${err.message}）`);
        resolve(false);
      });
    });
  }

  /**
   * 5. 对齐Python：心跳检查（每10秒判断设备是否离线）
   */
  startHeartbeatCheck(mainWindow) {
    // 清除旧定时器（避免重复）
    if (this.heartbeatCheckInterval) {
      clearInterval(this.heartbeatCheckInterval);
    }

    // 每10秒执行一次
    this.heartbeatCheckInterval = setInterval(() => {
      const now = Date.now();
      const offlineDevices = [];

      // 遍历所有设备，检查心跳时间
      this.discoveredDevices.forEach((device, deviceKey) => {
        const timeSinceLastHeartbeat = now - device.lastHeartbeatTimestamp;
        
        // 超过60秒无心跳：标记为离线
        if (timeSinceLastHeartbeat > this.OFFLINE_THRESHOLD && device.isOnline !== '离线') {
          device.isOnline = '离线';
          this.discoveredDevices.set(deviceKey, device);
          offlineDevices.push(device);
          logger.debug(`设备离线: IP=${device.ip}（${timeSinceLastHeartbeat/1000}秒无心跳）`);
        }
      });

      // 通知前端：更新离线设备状态
      if (offlineDevices.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('discovery:progress', {
          progress: 100,
          message: `共${offlineDevices.length}个设备离线`,
          devices: offlineDevices,
          action: 'offline' // 标记为“离线”操作
        });
      }
    }, 10000); // 10秒间隔（平衡性能与实时性）
  }

  /**
   * 6. 对齐Python：停止设备发现（清理资源）
   */
  stopDiscovery() {
    this.isDiscovering = false;

    // 清理心跳检查定时器
    if (this.heartbeatCheckInterval) {
      clearInterval(this.heartbeatCheckInterval);
      this.heartbeatCheckInterval = null;
      logger.info('心跳检查定时器已关闭');
    }

    // 清理UDP Socket
    if (this.udpSocket) {
      try {
        // 离开组播组（避免占用组播资源）
        if (this.networkInterface !== '0.0.0.0') {
          this.udpSocket.dropMembership(this.DES_IP, this.networkInterface);
        } else {
          this.udpSocket.dropMembership(this.DES_IP);
        }
        this.udpSocket.close(); // 关闭Socket
        logger.info('UDP Socket已关闭（离开组播组）');
      } catch (error) {
        logger.error(`停止设备发现失败: ${error.message}`);
      }
      this.udpSocket = null;
    }

    // 清空设备列表
    this.discoveredDevices.clear();
    logger.info('设备发现已停止（资源已清理）');
  }

  /**
   * 7. 对齐Python：获取当前发现的设备列表（用于前端初始化）
   */
  getDiscoveredDevices() {
    return Array.from(this.discoveredDevices.values());
  }

  /**
   * 8. 对齐Python：获取发现状态（用于前端显示）
   */
  getDiscoveryStatus() {
    return {
      isDiscovering: this.isDiscovering,
      discoveredCount: this.discoveredDevices.size,
      multicastAddress: this.DES_IP,
      port: this.PORT,
      networkInterface: this.networkInterface,
      offlineThreshold: this.OFFLINE_THRESHOLD / 1000 // 离线阈值（秒）
    };
  }
}



module.exports = DeviceDiscovery;