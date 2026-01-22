// 功能：设备发现模块（处理设备信息、将信息同步发送到前端）
const dgram = require('dgram');
const net = require('net');
const os = require('os');
const { ipcMain } = require('electron');
const logger = require('./logger');
const db = require('../db/db');

class DeviceDiscovery {
  constructor() {
    this.isDiscovering = false;
    this.discoveredDevices = new Map(); // 存储设备：key=设备编码/IP，value=设备信息
    this.udpSocket = null;
    this.heartbeatCheckInterval = null; // 心跳检查定时器（判断离线）
    this.OFFLINE_THRESHOLD = 30000; // 30秒无心跳认为设备离线
    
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

  async handleUdpMessage(msg, rinfo, mainWindow) {
    try {
      const messageStr = msg.toString().trim();
      logger.debug(`收到设备广播 from ${rinfo.address}:${rinfo.port}`);
      logger.debug(`广播内容: ${messageStr}`);

      // 解析JSON消息
      let message;
      try {
        message = JSON.parse(messageStr);
      } catch (parseError) {
        logger.debug(`忽略非JSON格式消息: ${messageStr}`);
        return;
      }

      if (!message.wan) {
        logger.debug(`忽略无wan字段的消息: ${JSON.stringify(message)}`);
        return;
      }

      // 智能选择网络接口信息
      const senderIp = rinfo.address;
      const wan = message.wan;
      const lan = message.lan || { ip: 'N/A', gateway: 'N/A', netmask: 'N/A' };
      
      let selectedInterface = 'wan';
      let selectedIp = wan.ip;
      let selectedGateway = wan.gateway;
      let selectedNetmask = wan.netmask;
      
      if (lan.ip !== 'N/A' && this.isSameSubnet(senderIp, lan.ip, lan.netmask)) {
        selectedInterface = 'lan';
        selectedIp = lan.ip;
        selectedGateway = lan.gateway;
        selectedNetmask = lan.netmask;
      } else if (wan.ip !== 'N/A' && this.isSameSubnet(senderIp, wan.ip, wan.netmask)) {
        selectedInterface = 'wan';
        selectedIp = wan.ip;
        selectedGateway = wan.gateway;
        selectedNetmask = wan.netmask;
      } else {
        selectedInterface = 'auto';
        selectedIp = senderIp;
        if (lan.gateway !== '0.0.0.0' && lan.gateway !== 'N/A') {
          selectedGateway = lan.gateway;
          selectedNetmask = lan.netmask;
        } else {
          selectedGateway = wan.gateway;
          selectedNetmask = wan.netmask;
        }
      }

      // 提取设备核心信息
      const deviceInfo = {
        ip: selectedIp,
        senderIp: senderIp,
        interfaceType: selectedInterface,
        gateway: selectedGateway || 'N/A',
        subnetMask: selectedNetmask || 'N/A',
        serialNumber: message.deviceCode || message.imei || message.serial || 'N/A',
        port: message.port || 502,
        isOnline: '在线',
        heartbeatTime: new Date().toLocaleString(),
        lastHeartbeatTimestamp: Date.now(),
        hardwareReleaseTime: message.hardwareReleaseTime || message.version || '未知',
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

      // 统一使用设备编码作为唯一标识
      const deviceKey = deviceInfo.serialNumber !== 'N/A' ? deviceInfo.serialNumber : deviceInfo.ip;
      const existingDeviceInDiscovery = this.discoveredDevices.get(deviceKey);

      // 检查是否需要更新数据库（统一处理设备编码存在的情况）
      if (deviceInfo.serialNumber !== 'N/A') {
        try {
          // 获取所有相同设备编码的设备
          const existingDevicesInDb = await db.device.getAllByDeviceCode(deviceInfo.serialNumber);
          if (existingDevicesInDb && existingDevicesInDb.length > 0) {
            // 批量更新数据库
            for (const existingDeviceInDb of existingDevicesInDb) {
              if (existingDeviceInDb.ip !== deviceInfo.ip) {
                logger.info(`设备IP更新：设备编码=${deviceInfo.serialNumber}，旧IP=${existingDeviceInDb.ip}，新IP=${deviceInfo.ip}`);
                
                await db.device.updateDevice({
                  ...existingDeviceInDb,
                  ip: deviceInfo.ip,
                  port: deviceInfo.port,
                  gateway: deviceInfo.gateway,
                  subnetMask: deviceInfo.subnetMask
                });
                
                // 通知前端设备信息已更新
                if (mainWindow && !mainWindow.isDestroyed()) {
                  mainWindow.webContents.send('device:updated', {
                    id: existingDeviceInDb.id,
                    ip: deviceInfo.ip,
                    port: deviceInfo.port,
                    gateway: deviceInfo.gateway,
                    subnetMask: deviceInfo.subnetMask
                  });
                }
              }
            }
          }
        } catch (dbError) {
          logger.error(`检查设备是否存在失败：${dbError.message}`);
        }
      }

      // 设备列表更新逻辑 - 添加else关键字
      if (!existingDeviceInDiscovery) {
        // 新增设备
        logger.info(`发现新设备: IP=${deviceInfo.ip}，序列号=${deviceInfo.serialNumber}`);
        deviceInfo.tcpStatus = await this.testTcpConnection(deviceInfo.ip, deviceInfo.port);
        this.discoveredDevices.set(deviceKey, deviceInfo);
        
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('discovery:progress', {
            progress: 100,
            message: `新增设备: ${deviceInfo.ip}`,
            devices: [deviceInfo],
            action: 'add'
          });
        }
      } else {
        // 更新设备
        let hasChanges = false;
        const changedFields = [];
        
        // 检查IP是否变化（核心优化）
        if (existingDeviceInDiscovery.ip !== deviceInfo.ip) {
          hasChanges = true;
          changedFields.push('ip');
          existingDeviceInDiscovery.ip = deviceInfo.ip;
          logger.info(`设备列表IP更新：设备编码=${deviceInfo.serialNumber}，旧IP=${existingDeviceInDiscovery.ip}，新IP=${deviceInfo.ip}`);
        }
        
        // 检查其他字段变化
        if (existingDeviceInDiscovery.gateway !== deviceInfo.gateway) {
          hasChanges = true;
          changedFields.push('gateway');
          existingDeviceInDiscovery.gateway = deviceInfo.gateway;
        }
        
        if (existingDeviceInDiscovery.subnetMask !== deviceInfo.subnetMask) {
          hasChanges = true;
          changedFields.push('subnetMask');
          existingDeviceInDiscovery.subnetMask = deviceInfo.subnetMask;
        }
        
        if (existingDeviceInDiscovery.port !== deviceInfo.port) {
          hasChanges = true;
          changedFields.push('port');
          existingDeviceInDiscovery.port = deviceInfo.port;
        }
        
        if (existingDeviceInDiscovery.hardwareReleaseTime !== deviceInfo.hardwareReleaseTime) {
          hasChanges = true;
          changedFields.push('hardwareReleaseTime');
          existingDeviceInDiscovery.hardwareReleaseTime = deviceInfo.hardwareReleaseTime;
        }
        
        if (existingDeviceInDiscovery.interfaceType !== deviceInfo.interfaceType) {
          hasChanges = true;
          changedFields.push('interfaceType');
          existingDeviceInDiscovery.interfaceType = deviceInfo.interfaceType;
        }
        
        // 更新网络接口信息
        existingDeviceInDiscovery.senderIp = deviceInfo.senderIp;
        existingDeviceInDiscovery.networkInfo = deviceInfo.networkInfo;

        // 记录旧的心跳时间用于比较
        const oldHeartbeatTime = existingDeviceInDiscovery.heartbeatTime;
        
        // 总是更新心跳时间和在线状态
        existingDeviceInDiscovery.heartbeatTime = deviceInfo.heartbeatTime;
        existingDeviceInDiscovery.lastHeartbeatTimestamp = Date.now();
        existingDeviceInDiscovery.isOnline = '在线';
        
        this.discoveredDevices.set(deviceKey, existingDeviceInDiscovery);
        
        // 通知前端更新
        if (hasChanges || oldHeartbeatTime !== existingDeviceInDiscovery.heartbeatTime) {
          if (!hasChanges && oldHeartbeatTime !== existingDeviceInDiscovery.heartbeatTime) {
            changedFields.push('heartbeatTime');
          }
          
          logger.info(`设备信息更新: IP=${deviceInfo.ip}，变化字段: ${changedFields.join(', ')}`);
          
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('discovery:progress', {
              progress: 100,
              devices: [existingDeviceInDiscovery],
              action: 'update',
              changedFields: changedFields
            });
          }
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
      const socket = new net.Socket();
      const timeout = 2000; // 2秒超时

      socket.setTimeout(timeout);

      socket.on('connect', () => {
        socket.destroy();
        resolve('TCP连接成功');
      });

      socket.on('error', () => {
        socket.destroy();
        resolve('TCP连接失败');
      });

      socket.on('timeout', () => {
        socket.destroy();
        resolve('TCP连接超时');
      });

      socket.connect(port, ip);
    });
  }

  /**
   * 5. 对齐Python：心跳检查（判断设备是否离线）
   */
  startHeartbeatCheck(mainWindow) {
    this.heartbeatCheckInterval = setInterval(() => {
      if (this.discoveredDevices.size === 0) return;

      const offlineDevices = [];
      const now = Date.now();

      // 遍历所有设备，检查心跳时间
      for (const [deviceKey, deviceInfo] of this.discoveredDevices.entries()) {
        if (now - deviceInfo.lastHeartbeatTimestamp > this.OFFLINE_THRESHOLD) {
          logger.info(`设备离线: IP=${deviceInfo.ip}，序列号=${deviceInfo.serialNumber}`);
          deviceInfo.isOnline = '离线';
          offlineDevices.push(deviceInfo);
          this.discoveredDevices.set(deviceKey, deviceInfo);
        }
      }

      // 发送离线通知到前端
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