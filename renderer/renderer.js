// 等待Vue和Element UI加载完成
const app = document.getElementById('app');
if (!app) {
  console.error('未找到app元素');
}

// 移除require语句，直接使用全局的CalibrationManager类
// CalibrationManager类现在通过script标签引入，在全局作用域中可用

// 确保Vue实例在DOM完全加载后才创建
document.addEventListener('DOMContentLoaded', () => {
  const vm = new Vue({
    el: '#app',
    // 在data()方法中更新deviceForm
    data() {
      return {
        devices: [], // 设备列表
        showAddDeviceModal: false, // 添加设备弹窗状态
        deviceForm: { ip: '', port: null, username: '', password: '', batch: '' }, // 设备表单数据
        editingDevice: null, // 当前编辑的设备ID（null表示添加新设备）
        selectedDeviceIds: [], // 选中的设备ID集合
        isTesting: false, // 测试状态标志（true表示正在测试）
        historicalIps: [], // IP地址历史记录（用于自动补全）
        historicalPorts: [], // 端口历史记录（用于自动补全）
        configLocalIP: false, // 本机IP配置弹窗状态
        currentLocalIP: '127.0.0.1',
        networkInterfaces: [],
        showSystemConfig: false, // 系统配置弹窗状态
        activeConfigTab: 'ip', // 当前激活的配置标签页
        availablePorts: [], // 可用串口列表
        rs485Form: {
          selectedPort: '' // 选择的串口
        },
        localIPForm: {
          selectedInterface: null,
          customIP: ''
        },
        
        // 分页相关数据
        currentPage: 1, // 当前页码
        pageSize: 10, // 每页显示数量
        totalDevices: 0, // 设备总数量
        
        // 标定相关数据
        showCalibrationModal: false, // 标定弹窗状态
        calibratingDevice: null, // 当前标定的设备
        calibrationForm: {
          testResult: 'pass',
          failureReason: '',
          failedComponents: []
        },
        
        // 标定管理器 - 初始化为null，在mounted中初始化
        calibrationManager: null,
        
        // 表单验证规则
        formRules: {
          ip: [
            { required: true, message: 'IP地址不能为空', trigger: 'blur' },
            { validator: this.validateIp, trigger: 'blur' }
          ],
          port: [
            { required: true, message: '端口不能为空', trigger: 'blur' },
            { validator: this.validatePort, trigger: 'blur' }
          ],
          username: [
            { required: true, message: '用户名不能为空', trigger: 'blur' }
          ],
          password: [
            { required: true, message: '密码不能为空', trigger: 'blur' }
          ]
        }
      };
    },
    // 组件创建时加载设备列表
    created() {
      this.loadDevices();
    },
    // 组件挂载后立即注册监听器，不再延迟
    mounted() {
      console.log('组件已挂载，立即注册IPC监听器');
      this.registerIpcListeners();
      this.loadDevices();
      
      // 初始化标定管理器
      this.calibrationManager = new CalibrationManager(this);
    },
        // 添加watch监听器，监听showAddDeviceModal变化
    watch: {
      showAddDeviceModal(newVal) {
        // 当模态框打开且不是编辑模式时，初始化deviceForm
        if (newVal && !this.editingDevice) {
          this.deviceForm = { ip: '192.168.3.100', port: '34508', username: 'admin', password: 'Aa123456', batch: '' };
        }
      }
    },
    // 添加组件销毁钩子，清理监听器
    beforeDestroy() {
      console.log('组件即将销毁，移除所有IPC监听器');
      window.electronAPI.removeAllListeners('test:deviceProgress');
      window.electronAPI.removeAllListeners('test:batchProgress');
      window.electronAPI.removeAllListeners('test:batchComplete');
      window.electronAPI.removeAllListeners('device:statusUpdated'); // 清理TCP状态监听器
    },
    methods: {
      // 注册Electron IPC监听
     // renderer.js - 修改事件监听和更新逻辑

    // 在registerIpcListeners方法中，添加更多监听器
    registerIpcListeners() {
      console.log('开始注册测试进度更新监听器');
      
      if (!window.electronAPI) {
        console.error('window.electronAPI 不存在！');
        return;
      }
      
      // 移除所有旧监听器
      try {
        window.electronAPI.removeAllListeners('test:deviceProgress');
        window.electronAPI.removeAllListeners('test:deviceComplete');
        window.electronAPI.removeAllListeners('test:resultUpdated');
        window.electronAPI.removeAllListeners('device:testResultUpdated');
        console.log('已移除旧的测试事件监听器');
      } catch (error) {
        console.warn('移除旧监听器失败:', error);
      }
      
      // 1. 设备测试进度监听器
      this.testProgressListener = window.electronAPI.onTestDeviceProgress((event, data) => {
        console.log('渲染进程收到设备测试进度更新事件:', data);
        this.handleTestProgressUpdate(data);
      });
      
      // 2. 设备测试完成监听器
      this.testCompleteListener = window.electronAPI.onTestDeviceComplete((event, data) => {
        console.log('渲染进程收到设备测试完成事件:', data);
        this.handleTestComplete(data);
      });
      
      // 3. 测试结果更新监听器（新增）
      this.testResultUpdatedListener = window.electronAPI.onTestResultUpdated((event, data) => {
        console.log('渲染进程收到测试结果更新事件:', data);
        this.handleTestResultUpdated(data);
      });
      
      // 4. 设备测试结果更新监听器（从数据库更新触发）
      this.deviceTestResultUpdatedListener = window.electronAPI.onDeviceTestResultUpdated((event, data) => {
        console.log('渲染进程收到设备测试结果数据库更新事件:', data);
        this.handleDeviceTestResultUpdated(data);
      });

       // 5. TCP状态更新监听器
      this.tcpStatusListener = window.electronAPI.onDeviceStatusUpdated((event, data) => {
    
        this.handleDeviceStatusUpdated(data);
      });
      
      console.log('IPC监听器注册完成');
    },

    // 新增：处理TCP状态更新事件
    // 修改后：
  handleDeviceStatusUpdated(data) {
    try {
      if (!data || !data.deviceId) {
        return;  // 移除警告日志
      }
      
      const deviceId = parseInt(data.deviceId);
      const deviceIndex = this.devices.findIndex(d => d.id === deviceId);
      
      if (deviceIndex !== -1) {
        // 使用Vue.set确保响应式更新
        this.$set(this.devices[deviceIndex], 'tcpStatus', data.tcpStatus);
        
        // 只在设备状态变为"已连接"时打印日志
        if (data.tcpStatus) {
          console.log(`设备 ${deviceId} TCP状态已更新为: 已连接`);
        }
        
        // 强制视图更新
        this.$forceUpdate();
      }
    } catch (error) {
      // 可以考虑保留错误日志以便调试
      console.error('处理TCP状态更新失败:', error);
    }
  },

  // 新增：处理测试结果更新事件
  handleTestResultUpdated(data) {
    try {
      console.log('处理测试结果更新:', data);
      
      if (!data || !data.deviceId) {
        console.warn('测试结果更新数据无效');
        return;
      }
      
      const deviceId = parseInt(data.deviceId);
      const deviceIndex = this.devices.findIndex(d => d.id === deviceId);
      
      if (deviceIndex !== -1) {
        // 使用Vue.set确保响应式更新
        this.$set(this.devices[deviceIndex], 'testResult', data.testResult || 'pending');
        this.$set(this.devices[deviceIndex], 'progress', data.progress || 0);
        this.$set(this.devices[deviceIndex], 'message', data.failureReasons || '测试完成');
        
        console.log(`设备 ${deviceId} 测试结果已更新为: ${data.testResult}, 进度: ${data.progress}%`);
        
        // 强制视图更新
        this.$forceUpdate();
        
        // 可选：重新加载设备列表以确保数据一致性
        setTimeout(() => {
          this.loadDevices();
        }, 500);
      } else {
        this.loadDevices();
      }
    } catch (error) {
      console.error('处理测试结果更新失败:', error);
    }
  },

  // 新增：处理设备测试完成事件
  handleTestComplete(data) {
    console.log('处理设备测试完成事件:', data);
    
    // 映射状态到测试结果
    const statusMap = {
      'completed': 'pass',
      'failed': 'fail',
      'cancelled': 'pending',
      'success': 'pass',
      'error': 'fail',
      'running': 'running'
    };
    
    const testResult = statusMap[data.status] || 'pending';
    
    // 更新设备状态
    this.handleTestResultUpdated({
      deviceId: data.deviceId,
      deviceIp: data.deviceIp,
      testResult: testResult,
      progress: 100,
      failureReasons: data.error || data.message || '',
      faultyComponents: data.faultyComponents || []
    });
  },

  // 新增：处理测试进度更新事件 - 修复前端报错和进度更新
  handleTestProgressUpdate(data) {
    try {
      console.log('处理设备测试进度更新:', data);
      
      if (!data || !data.deviceId) {
        console.warn('测试进度更新数据无效');
        return;
      }
      
      // 查找对应的设备
      const deviceId = parseInt(data.deviceId);
      let device = this.devices.find(d => d.id === deviceId);
      
      // 如果没有找到设备，尝试通过IP查找
      if (!device && data.deviceIp) {
        device = this.devices.find(d => d.ip === data.deviceIp);
        console.log(`通过IP ${data.deviceIp} 查找设备:`, device ? '找到' : '未找到');
      }
      
      // 如果找到设备，更新其数据
      if (device) {
        console.log(`找到设备 ${device.ip}，准备更新进度数据`);
        // 使用现有的updateDeviceData方法更新设备数据
        this.updateDeviceData(device, data);
      } else {
        console.warn(`未找到设备ID: ${deviceId} 或 IP: ${data.deviceIp}，测试进度更新失败`);
        // 如果找不到设备，尝试重新加载设备列表
        this.loadDevices();
      }
    } catch (error) {
      console.error('处理设备测试进度更新失败:', error);
    }
  },

  // 新增：处理数据库触发的测试结果更新
  handleDeviceTestResultUpdated(data) {
    console.log('处理数据库触发的测试结果更新:', data);
    
    // 立即重新加载设备列表以获取最新数据
    this.loadDevices();
  },

  // 修改：优化设备数据更新方法
  updateDeviceData(device, data) {
    console.log(`更新设备 ${device.ip} 的数据:`, data);
    
    // 确保progress是数字类型
    const newProgress = typeof data.progress === 'number' ? data.progress : 0;
    
    // 确定测试结果
    let testResult = device.testResult;
    if (data.status) {
      const statusMap = {
        'completed': 'pass',
        'failed': 'fail', 
        'running': 'running',
        'cancelled': 'pending',
        'success': 'pass',
        'error': 'fail'
      };
      testResult = statusMap[data.status] || 'pending';
    }
    
    // 如果进度为100%，确保测试结果为完成状态
    if (newProgress === 100 && testResult === 'running') {
      testResult = 'pass'; // 默认认为完成就是通过
    }
    
    // 使用Vue.set确保响应式更新
    this.$set(device, 'progress', newProgress);
    this.$set(device, 'testResult', testResult);
    this.$set(device, 'currentFunction', data.currentFunction || '');
    this.$set(device, 'message', data.message || '');
    
    console.log(`设备 ${device.ip} 已更新 - 进度: ${device.progress}%, 测试结果: ${device.testResult}`);
    
    // 如果测试完成（进度100%），强制重新加载设备列表以确保数据同步
    if (newProgress === 100) {
      setTimeout(() => {
        console.log(`设备 ${device.ip} 测试完成，重新加载设备列表`);
        this.loadDevices();
      }, 300);
    }
    
    // 强制更新视图
    this.$forceUpdate();
  },

  // 在loadDevices方法中，添加调试日志
  async loadDevices() {
    try {
      console.log('开始加载设备列表...');
      
      // 调用主进程API获取当前页设备数据
      const result = await window.electronAPI.getDevicesByPage({
        page: this.currentPage,
        pageSize: this.pageSize
      });
      
      if (!result.success) {
        console.warn('获取设备列表失败:', result.error);
        this.$message.warning('获取设备列表失败，请刷新页面重试');
        return;
      }
      
      // 处理设备列表数据
      this.devices = Array.isArray(result.list) 
        ? result.list.map(device => ({
            ...device,
            progress: device.progress || 0,
            testResult: device.testResult || 'pending',
            tcpStatus: device.tcpStatus || false,
            currentFunction: device.currentFunction || '',
            message: device.message || ''
          }))
        : [];
          
      this.totalDevices = result.total || 0;
      
      console.log(`设备列表加载完成，共 ${this.totalDevices} 个设备，当前页显示 ${this.devices.length} 个`);
      console.log('设备测试结果详情:', this.devices.map(d => ({
        id: d.id,
        ip: d.ip,
        progress: d.progress,
        testResult: d.testResult,
        message: d.message
      })));
      
    } catch (error) {
      console.error('加载设备列表时发生错误:', error);
      this.devices = [];
      this.totalDevices = 0;
      this.$message.error(`加载设备列表失败：${error.message || '未知错误'}`);
    }
  },
      
      // 处理测试结果点击事件
      handleTestResultClick(device) {
        console.log('点击测试结果:', device);
        if (this.calibrationManager && typeof this.calibrationManager.handleTestResultClick === 'function') {
          this.calibrationManager.handleTestResultClick(device);
        } else {
          console.warn('calibrationManager.handleTestResultClick 方法不可用');
          // 如果标定管理器不可用，直接打开标定弹窗
          this.openCalibrationModal(device);
        }
      },
      
      // 处理关闭标定弹窗
      handleCloseCalibrationModal() {
        if (this.calibrationManager && typeof this.calibrationManager.closeCalibrationModal === 'function') {
          this.calibrationManager.closeCalibrationModal();
        } else {
          console.warn('calibrationManager.closeCalibrationModal 方法不可用');
          // 如果标定管理器不可用，直接关闭弹窗
          this.showCalibrationModal = false;
        }
      },
      
      // 处理测试结果变更
      handleTestResultChange(value) {
        if (this.calibrationManager && typeof this.calibrationManager.handleTestResultChange === 'function') {
          this.calibrationManager.handleTestResultChange(value);
        } else {
          console.warn('calibrationManager.handleTestResultChange 方法不可用');
        }
      },
      
      // 处理元器件变更
      handleComponentChange(component) {
        if (this.calibrationManager && typeof this.calibrationManager.handleComponentChange === 'function') {
          this.calibrationManager.handleComponentChange(component);
        } else {
          console.warn('calibrationManager.handleComponentChange 方法不可用');
        }
      },
      
      // 处理确认标定
      handleConfirmCalibration() {
        if (this.calibrationManager && typeof this.calibrationManager.confirmCalibration === 'function') {  /// 确认标定
          this.calibrationManager.confirmCalibration();
        } else {
          console.warn('calibrationManager.confirmCalibration 方法不可用');
          alert('标定功能暂不可用，请刷新页面重试');
        }
      },
      
      // 打开标定弹窗
      openCalibrationModal(device) {
        this.calibratingDevice = device;
        this.showCalibrationModal = true;
      },

      
      // 显示本机IP配置弹窗
      async openLocalIPConfig() {
        try {
          console.log('点击了本机IP配置按钮，开始执行openLocalIPConfig方法');
          
          // 获取本机实际网络接口列表
          if (window.electronAPI && window.electronAPI.getNetworkInterfaces) {
            try {
              const result = await window.electronAPI.getNetworkInterfaces();
              if (result.success && result.interfaces && result.interfaces.length > 0) {
                console.log('获取网络接口成功:', result.interfaces);
                this.networkInterfaces = result.interfaces;
              } else {
                console.warn('未获取到网络接口，使用默认值');
                // 如果获取失败，使用默认值
                this.networkInterfaces = [
                  { name: '本地连接', address: '192.168.1.100' },
                  { name: '无线连接', address: '192.168.1.101' }
                ];
              }
            } catch (error) {
              console.error('获取网络接口失败:', error);
              this.networkInterfaces = [
                { name: '本地连接', address: '192.168.1.100' },
                { name: '无线连接', address: '192.168.1.101' }
              ];
            }
          } else {
            console.warn('electronAPI不可用，使用默认网络接口');
            this.networkInterfaces = [
              { name: '本地连接', address: '192.168.1.100' },
              { name: '无线连接', address: '192.168.1.101' }
            ];
          }
          
          // 重置表单
          this.localIPForm = {
            selectedInterface: null
          };
      
           // 获取已配置的本机IP
        if (window.electronAPI && window.electronAPI.getLocalIP) {
          try {
            const ipResult = await window.electronAPI.getLocalIP();
            if (ipResult.success && ipResult.localIP) {
              console.log('获取已配置的本机IP成功:', ipResult.localIP);
              this.currentLocalIP = ipResult.localIP;
              // 检查网络接口列表中是否有匹配的IP，如果有则选中
const matchedInterface = this.networkInterfaces.find(iface => iface.address === ipResult.localIP);
              if (matchedInterface) {
                this.localIPForm.selectedInterface = matchedInterface.address;
              }
}
          } catch (error) {
            console.error('获取已配置的本机IP失败:', error);
          }
        }
          
          console.log('准备显示本机IP配置弹窗，configLocalIP设置为true');
          this.configLocalIP = true;
          console.log('弹窗显示状态已设置，当前configLocalIP:', this.configLocalIP);
          
        } catch (error) {
          console.error('打开本机IP配置失败:', error);
          console.error('错误详情:', error.stack);
          this.$message.error('打开本机IP配置失败: ' + error.message);
        }
      },
      
      // 处理网络接口选择
      handleInterfaceSelect(interfaceInfo) {
        if (interfaceInfo) {
          this.localIPForm.customIP = interfaceInfo.address;
        }
      },
      
      // 处理自定义IP输入
      handleCustomIPInput() {
        this.localIPForm.selectedInterface = null;
      },
// 保存本机IP配置
      async saveLocalIPConfig() {
        if (!this.localIPForm.selectedInterface) {
          this.$message.error('请选择网络接口');
          return;
        }
        
        // 现在selectedInterface直接就是IP地址了
        const ipAddress = this.localIPForm.selectedInterface;
        
        try {
          // 使用预加载脚本中定义的方法
          const result = await window.electronAPI.setLocalIP(ipAddress);
          if (result.success) {
            this.$message.success('本机IP配置保存成功');
            this.configLocalIP = false;
          } else {
            this.$message.error('保存本机IP配置失败: ' + result.error);
          }
        } catch (error) {
          console.error('保存本机IP配置失败:', error);
          this.$message.error('保存本机IP配置失败: ' + error.message);
        }
      },
      
      // 关闭本机IP配置弹窗
      handleCloseLocalIPConfig() {
        this.configLocalIP = false;
        this.localIPForm = {
          selectedInterface: null
        };
},
      
      // 加载设备列表（带分页）并同步IP/端口历史记录
      async loadDevices() {
        try {
          console.log('开始加载设备列表...');
          
          // 调用主进程API获取当前页设备数据
          const result = await window.electronAPI.getDevicesByPage({
            page: this.currentPage,
            pageSize: this.pageSize
          });
          
          if (!result.success) {
            console.warn('获取设备列表失败:', result.error);
            this.$message.warning('获取设备列表失败，请刷新页面重试');
            return;
          }
          
          // 处理设备列表数据（确保字段存在且类型正确）
          this.devices = Array.isArray(result.list) 
            ? result.list.map(device => ({
                ...device,
                progress: device.progress || 0,  //
                testResult: device.testResult || 'pending',
                tcpStatus: device.tcpStatus || false,
                currentFunction: device.currentFunction || '',
                message: device.message || ''
              }))
            : [];
              
          this.totalDevices = result.total || 0;
          
          // 同步IP和端口的历史记录
          this.syncHistoricalIps();
          this.syncHistoricalPorts();
          
          console.log(`设备列表加载完成，共 ${this.totalDevices} 个设备，当前页显示 ${this.devices.length} 个`);
          console.log('设备列表详情:', this.devices.map(d => ({
            id: d.id,
            ip: d.ip,
            progress: d.progress,
            testResult: d.testResult
          })));
          
          if (this.devices.length === 0 && this.currentPage === 1) {
            this.$message.info('当前没有设备，请添加新设备');
          }
        } catch (error) {
          console.error('加载设备列表时发生错误:', error);
          this.devices = [];
          this.totalDevices = 0;
          this.$message.error(`加载设备列表失败：${error.message || '未知错误'}`);
}
      },
      
      // 同步IP历史记录（去重）
      syncHistoricalIps() {
        const newIps = this.devices
          .map(device => device.ip)
          .filter(ip => ip && typeof ip === 'string')
          .filter((ip, index, self) => self.indexOf(ip) === index)
          .map(ip => ({ ip }));
        
        const allIps = [...this.historicalIps, ...newIps];
        this.historicalIps = allIps.filter((item, index, self) => 
          self.findIndex(i => i.ip === item.ip) === index
        );
      },
      
      // 同步端口历史记录（去重，最多保留10条）
      syncHistoricalPorts() {
        const newPorts = this.devices
          .map(device => device.port)
          .filter(port => port !== null && !isNaN(port))
          .filter((port, index, self) => self.indexOf(port) === index)
          .map(port => ({ port: String(port) }));
        
        const allPorts = [...this.historicalPorts, ...newPorts];
        this.historicalPorts = allPorts
          .filter((item, index, self) =>
            self.findIndex(i => i.port === item.port) === index
          )
          .slice(-10);
      },
     

      mapStatusToResult(status) {
        const statusMap = {
          'success': 'pass',
          'error': 'fail', 
          'running': 'running',
          'cancelled': 'pending'
        };
return statusMap[status] || 'pending';
      },
      
      // 分页-切换页码
      handleCurrentChange(currentPage) {
        this.currentPage = currentPage;
        this.loadDevices();
      },
      
      // 分页-切换每页数量
      handleSizeChange(pageSize) {
        this.pageSize = pageSize;
        this.currentPage = 1;
        this.loadDevices();
      },
      
// 添加设备
      async addDevice() {
        try { 
          this.$refs.deviceForm.validate(async (isValid) => { 
            if (isValid) {
              const formData = {
                ...this.deviceForm,
                port: Number(this.deviceForm.port)
              };
              
              const result = await window.electronAPI.addDevice(formData);
              if (result.success) {
                this.$message.success('设备添加成功');
                this.handleCloseModal();
                this.currentPage = 1;
                this.loadDevices();
              } else {
                this.$message.error(`添加设备失败：${result.error || '未知错误'}`);
              }
            } else {
              this.$message.warning('表单验证失败，请检查输入内容');
            }
          });
        } catch (error) {
          console.error('添加设备时发生异常:', error);
          this.$message.error(`添加设备失败：${error.message}`);
        }
      },
      

      // 更新设备
      async updateDevice() {
        try {
          this.$refs.deviceForm.validate(async (isValid) => {
            if (isValid) {
              const formData = {
                ...this.deviceForm,
                port: Number(this.deviceForm.port)
              };
              
              const result = await window.electronAPI.updateDevice(formData);
              if (result.success) {
              this.$message.success('设备更新成功');
                this.handleCloseModal();
                this.loadDevices();
              } else {
                this.$message.error(`更新设备失败：${result.error}`);
              }
            }
          });
        } catch (error) {
          console.error('更新设备时发生异常:', error);
          this.$message.error(`更新设备失败：${error.message}`);
        }
      },
      // 自定义端口验证器
      validatePort(rule, value, callback) {
        if (!value) {
          return callback(new Error('端口不能为空'));
        }
        
        const port = parseInt(value, 10);
        if (isNaN(port) || port < 1 || port > 65535) {
          callback(new Error('端口号必须在1-65535之间'));
        } else {
          callback();
        }
      },

         // 获取故障器件名称（从枚举值转换）
      getComponentNameFromEnum(enumValue) {
        const componentEnumReverseMap = {
          0: 'RJ45',
          1: 'Audio out',
          2: 'DSP',
          3: 'RS485',
          4: 'Mic',
          5: 'Audio in',
          6: 'Relay'
        };
        return componentEnumReverseMap[enumValue] || '';
      },
     // 更新editDevice方法
      editDevice(device) {
        this.deviceForm = {
          id: device.id,
          ip: device.ip,
          port: Number(device.port),
          username: device.username || '',
          password: device.password || '',
          batch: device.batch || ''
        };
        this.editingDevice = device.id;
        this.showAddDeviceModal = true;
      },
      
      // 删除设备
      async deleteDevice(deviceId) {
        this.$confirm('确定要删除该设备吗？', '提示', {
          confirmButtonText: '确定',
          cancelButtonText: '取消',
          type: 'warning'
        }).then(async () => {
          try {
            const result = await window.electronAPI.deleteDevice(deviceId);
            if (result.success) {
              this.$message.success('设备删除成功');
              
              if (this.devices.length === 1 && this.currentPage > 1) {
                this.currentPage--;
              }
              
              this.loadDevices();
            } else {
              this.$message.error(`删除设备失败：${result.error}`);
            }
          } catch (error) {
            console.error('删除设备时发生异常:', error);
            this.$message.error(`删除设备失败：${error.message}`);
          }
        }).catch(() => {
          this.$message.info('已取消删除操作');
        });
      },
      
      // 关闭弹窗并重置表单// 更新handleCloseModal方法
      handleCloseModal() {
        this.deviceForm = { ip: '192.168.3.100', port: '34508', username: 'admin', password: 'Aa123456', batch: '' };
        this.editingDevice = null;
        if (this.$refs.deviceForm) {
          this.$refs.deviceForm.resetFields();
        }
        this.showAddDeviceModal = false;
      },
      
      // 表格选择行变化（更新选中设备ID）
      handleSelectionChange(selection) {
        this.selectedDeviceIds = selection.map(item => item.id);
      },
      
      // 开始测试（选中设备）
      async startTest() {
        if (this.selectedDeviceIds.length === 0) {
          this.$message.warning('请先选择要测试的设备');
          return;
        }
        
        try {
          this.isTesting = true;
          await window.electronAPI.startTest(this.selectedDeviceIds);
          this.$message.info('测试已开始');
        } catch (error) {
          console.error('开始测试失败:', error);
          this.$message.error('开始测试失败');
          this.isTesting = false;
        }
      },
      
      // 停止测试
      async stopTest() {
        try {
          await window.electronAPI.stopTest();
          this.isTesting = false;
          this.$message.info('测试已停止');
        } catch (error) {
          console.error('停止测试失败:', error);
          this.$message.error('停止测试失败');
        }
      },

    
      // 单设备一键测试
      async startSingleDeviceTest(device) {
        try {
          this.isTesting = true;
          await window.electronAPI.startTest([device.id]); // 调用现有的测试API，传入包含单个设备ID的数组
          this.$message.info(`设备 ${device.ip}:${device.port} 测试已开始`);
        } catch (error) {
          console.error('单设备测试失败:', error);
          this.$message.error(`设备测试失败：${error.message}`);
          this.isTesting = false;
        }
      },
      
      // 单设备停止测试
      async stopSingleDeviceTest(device) {
        try {
          await window.electronAPI.stopTest([device.id]); // 传递设备ID
          this.$message.info(`设备 ${device.ip}:${device.port} 测试已停止`);
        } catch (error) {
          console.error('停止单设备测试失败:', error);
          this.$message.error(`停止设备测试失败：${error.message}`);
        }
      },

      // 批量设备停止测试
      async stopSelectedTests() {
        if (this.selectedDeviceIds.length === 0) {
          this.$message.warning('请先选择要停止测试的设备');
          return;
        }
        
        try {
          await window.electronAPI.stopTest(this.selectedDeviceIds); // 传递选中的设备ID列表
          this.$message.info(`已停止选中的 ${this.selectedDeviceIds.length} 台设备测试`);
        } catch (error) {
          console.error('停止批量测试失败:', error);
          this.$message.error(`停止批量测试失败：${error.message}`);
        }
      },

      // 停止测试
      async stopTest() {
        try {
          await window.electronAPI.stopTest();
          this.isTesting = false;
          this.$message.info('测试已停止');
        } catch (error) {
          console.error('停止测试失败:', error);
          this.$message.error('停止测试失败');
        }
      },

    
      // 查看测试进度
      viewTestProgress() {
        this.$message.info('查看测试进度功能待实现');
      },
      
      
      // 导出测试结果
      async exportTestResult() {
        try {
          this.$message.info('开始导出设备信息...');
          let result;
          
          // 根据选中设备情况调用不同的导出API
          if (this.selectedDeviceIds.length > 0) {
            // 如果有选中设备，导出选中的设备
            result = await window.electronAPI.exportSelectedDevicesToExcel(this.selectedDeviceIds);
          } else {
            // 如果没有选中设备，导出所有设备
            result = await window.electronAPI.exportDevicesToExcel();
          }
          
          if (result.success) {
            this.$message.success(`导出成功！文件路径：${result.filePath}`);
          } else {
            this.$message.error(`导出失败：${result.message || result.error || '未知错误'}`);
          }
        } catch (error) {
          console.error('导出Excel时发生异常:', error);
          this.$message.error(`导出失败：${error.message || '未知错误'}`);
        }
      },

      // 设备发现 - 跳转到设备发现页面
      discoverDevices() {
        window.location.href = 'discovery.html';
      },
      
      // 设备重连
      reconnectDevices() {
        this.$message.info('设备重连功能待实现');
      },
      
      // IP地址自动补全查询
      queryIPAddresses(queryString, callback) {
        const results = queryString
          ? this.historicalIps.filter(item => 
              item.ip.toLowerCase().includes(queryString.toLowerCase())
            )
          : this.historicalIps;
        callback(results);
      },
      
      // 选择IP后的回调
      handleIPSelect(selectedIp) {
        this.deviceForm.ip = selectedIp.ip;
      },
      
      // 端口自动补全查询
      queryPorts(queryString, callback) {
        const results = queryString
          ? this.historicalPorts.filter(item => 
              item.port.toLowerCase().includes(queryString.toLowerCase())
            )
          : this.historicalPorts;
        callback(results);
      },
      
      // 选择端口后的回调
      handlePortSelect(selectedPort) {
        this.deviceForm.port = selectedPort.port;
      },
      
      // IP地址格式验证
      validateIp(rule, value, callback) {
        if (!value) {
          return callback(new Error('IP地址不能为空'));
        }
        const ipRegex = /^((25[0-5]|(2[0-4]|1\d|[1-9]|)\d)\.?\b){4}$/;
        if (ipRegex.test(value)) {
          callback();
        } else {
          callback(new Error('请输入有效的IP地址（如：192.168.1.1）'));
        }
      },
      
      // 获取测试结果标签类型
      getResultTagType(result) {
        const typeMap = {
          'pass': 'success',
          'fail': 'danger',
          'running': 'warning',
          'pending': 'info'
        };
        return typeMap[result] || 'info';
      },
      
      // 获取测试结果文本
      getResultText(result) {
        const textMap = {
          'pass': ' PASS',
          'fail': 'FAIL',
          'running': '测试中',
          'pending': '待测试'
        };
        return textMap[result] || result;
      },
      
      // 获取进度条状态
      getProgressStatus(testResult) {
        const statusMap = {
          'pass': 'success',
          'fail': 'exception', 
          'running': '',
          'pending': ''
        };
        return statusMap[testResult] || '';
      },

      // 打开系统配置弹窗
      openSystemConfig() {
        console.log('打开系统配置弹窗');
        this.showSystemConfig = true;
        this.activeConfigTab = 'ip';
        this.preloadSystemConfigData();
      },

      // 预加载系统配置数据
      async preloadSystemConfigData() {
        try {
          console.log('预加载系统配置数据');
          
          // 并行加载网络接口和串口数据，提高加载速度
          const [interfacesResult, portsResult, currentConfig] = await Promise.allSettled([
            window.electronAPI.getNetworkInterfaces(),
            window.electronAPI.getAvailablePorts(),
            window.electronAPI.getSystemConfig()
          ]);
          
          // 处理网络接口数据
          if (interfacesResult.status === 'fulfilled') {
            const interfaces = interfacesResult.value;
            // 增强数据过滤：确保接口名称和地址有效
            this.networkInterfaces = (interfaces || []).filter(iface => 
             iface && typeof iface === 'object' && iface.name && iface.address
            );
            console.log('网络接口数据加载成功:', this.networkInterfaces.length, this.networkInterfaces);
          } else {
            console.error('加载网络接口失败:', interfacesResult.reason);
            this.networkInterfaces = [];
          }
          
          // 处理串口数据
          if (portsResult.status === 'fulfilled') {
            const ports = portsResult.value;
            // 处理完整的端口信息，支持对象格式（新）和字符串格式（旧）
            this.availablePorts = (ports || []).map(port => {
              // 如果是对象格式（新），使用path属性
              if (typeof port === 'object' && port !== null && port.path) {
                return port.path;
              }
              // 如果是字符串格式（旧），直接使用
              if (typeof port === 'string' && port.trim() !== '') {
                return port;
              }
              return null;
            }).filter(port => port !== null);
            console.log('可用串口数据加载成功:', this.availablePorts.length, this.availablePorts);
          } else {
            console.error('加载串口数据失败:', portsResult.reason);
            this.availablePorts = [];
          }
          
          // 处理当前配置
          if (currentConfig.status === 'fulfilled' && currentConfig.value) {
            const config = currentConfig.value;
            if (config.localIP) {
              this.localIPForm.selectedInterface = config.localIP;
            }
            if (config.rs485Port) {
              this.rs485Form.selectedPort = config.rs485Port;
            }
            console.log('当前配置加载成功:', config);
          } else {
            console.error('加载当前配置失败:', currentConfig.reason);
          }
          
          // 如果数据为空，显示提示信息
          if (this.networkInterfaces.length === 0) {
            console.warn('未检测到有效的网络接口，请检查网络连接');
          }
          if (this.availablePorts.length === 0) {
            console.warn('未检测到可用的串口设备');
          }
          
        } catch (error) {
          console.error('预加载系统配置数据失败:', error);
          this.$message.error('加载系统配置数据失败，请检查系统状态');
        }
      },

      // 保存系统配置
      async saveSystemConfig() {
        try {
          // 表单验证
          if (!this.localIPForm.selectedInterface) {
            this.$message.warning('请选择网络接口');
            return;
          }
          
          if (!this.rs485Form.selectedPort) {
            this.$message.warning('请选择RS485串口');
            return;
          }
          
          const configData = {
            localIP: this.localIPForm.selectedInterface,
            rs485Port: this.rs485Form.selectedPort
          };
          
          console.log('保存系统配置:', configData);
          
          const result = await window.electronAPI.saveSystemConfig(configData);
          if (result && result.success) {
            this.$message.success('系统配置保存成功');
            this.handleCloseSystemConfig();
            
            // 更新全局变量
            if (configData.rs485Port) {
              window.globalRS485Port = configData.rs485Port;
              console.log('RS485端口已设置为全局变量:', window.globalRS485Port);
            }
            
            // 发送配置更新事件
            if (window.electronAPI && typeof window.electronAPI.configUpdated === 'function') {
              window.electronAPI.configUpdated(configData);
            }
          } else {
            const errorMsg = result ? (result.error || '未知错误') : '保存失败';
            this.$message.error(`保存系统配置失败：${errorMsg}`);
          }
        } catch (error) {
          console.error('保存系统配置失败:', error);
          this.$message.error(`保存系统配置失败：${error.message || '未知错误'}`);
        }
      },

      // 关闭系统配置弹窗
      handleCloseSystemConfig() {
        this.showSystemConfig = false;
        this.activeConfigTab = 'ip';
        // 重置表单
        this.$refs.localIPForm && this.$refs.localIPForm.resetFields();
        this.$refs.rs485Form && this.$refs.rs485Form.resetFields();
      }      
    }
  });
});