// 等待Vue和Element UI加载完成
const app = document.getElementById('app');
if (!app) {
  console.error('未找到app元素');
}

// 移除require语句，直接使用全局的CalibrationManager类
// CalibrationManager类现在通过script标签引入，在全局作用域中可用

document.addEventListener('DOMContentLoaded', () => {
  const vm = new Vue({
    el: '#app',
    data() {
      return {
        devices: [], // 设备列表
        showAddDeviceModal: false, // 添加设备弹窗状态
        deviceForm: { ip: '', port: null, batch: '' }, // 设备表单数据
        editingDevice: null, // 当前编辑的设备ID（null表示添加新设备）
        selectedDeviceIds: [], // 选中的设备ID集合
        isTesting: false, // 测试状态标志（true表示正在测试）
        historicalIps: [], // IP地址历史记录（用于自动补全）
        historicalPorts: [], // 端口历史记录（用于自动补全）
        configLocalIP: false, // 本机IP配置弹窗状态
        currentLocalIP: '127.0.0.1',
        networkInterfaces: [],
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
    // 添加组件销毁钩子，清理监听器
    beforeDestroy() {
      console.log('组件即将销毁，移除所有IPC监听器');
      window.electronAPI.removeAllListeners('test:deviceProgress');
      window.electronAPI.removeAllListeners('test:batchProgress');
      window.electronAPI.removeAllListeners('test:batchComplete');
    },
    methods: {
      // 注册Electron IPC监听
      registerIpcListeners() {
        console.log('开始注册测试进度更新监听器');
        
        // 检查window.electronAPI是否存在
        if (!window.electronAPI) {
          console.error('window.electronAPI 不存在！');
          return;
        }
        
        // 检查onTestDeviceProgress方法是否存在
        if (typeof window.electronAPI.onTestDeviceProgress !== 'function') {
          console.error('window.electronAPI.onTestDeviceProgress 不是函数！');
          console.log('可用的electronAPI方法:', Object.keys(window.electronAPI));
          return;
        }
        
        // 移除可能存在的旧监听器，避免重复注册
        try {
          window.electronAPI.removeAllListeners('test:deviceProgress');
          console.log('已移除旧的test:deviceProgress监听器');
        } catch (error) {
          console.warn('移除旧监听器失败:', error);
        }
        
        // 保存监听器引用
        this.testProgressListener = window.electronAPI.onTestDeviceProgress((event, data) => {
          console.log('渲染进程收到设备测试进度更新事件:', data);
          try {
            console.log('渲染进程收到设备测试进度更新:', data);
            
            if (!data) {
              console.warn('收到的进度数据为空');
              return;
            }
            
            // 增强的设备查找逻辑
            let device = null;
            
            // 1. 优先通过ID查找
            if (data.deviceId) {
              device = this.devices.find(d => d.id === data.deviceId);
            }
            
            // 2. 其次通过IP查找
            if (!device && data.deviceIp) {
              console.log(`通过ID查找失败，尝试通过IP地址 ${data.deviceIp} 查找`);
              device = this.devices.find(d => d.ip === data.deviceIp);
            }
            
            // 3. 再次通过IP+端口组合查找
            if (!device && data.deviceIp && data.devicePort) {
              console.log(`通过IP查找失败，尝试通过IP+端口 ${data.deviceIp}:${data.devicePort} 查找`);
              device = this.devices.find(d => d.ip === data.deviceIp && d.port === data.devicePort);
            }
            
            // 4. 如果仍然找不到，尝试重新加载设备列表
            if (!device) {
              console.warn(`未找到设备: deviceId=${data.deviceId}, deviceIp=${data.deviceIp}`);
              console.log('当前设备列表:', this.devices.map(d => ({ id: d.id, ip: d.ip, port: d.port })));
              
              // 重新加载设备列表
              setTimeout(() => {
                this.loadDevices();
              }, 100);
              return;
            }
            
            console.log(`找到设备 ${device.ip}，准备更新进度: ${device.progress}% -> ${data.progress || 0}%`);
            
            // 确保progress是数字类型
            const newProgress = typeof data.progress === 'number' ? data.progress : 0;
            
            // 使用Vue.set确保响应式更新
            this.$set(device, 'progress', newProgress);
            this.$set(device, 'testResult', this.mapStatusToResult(data.status));
            this.$set(device, 'currentFunction', data.currentFunction || '');
            this.$set(device, 'message', data.message || '');
            
            console.log(`设备 ${device.ip} 进度已更新为: ${device.progress}%`);
            
            // 强制更新视图
            this.$forceUpdate();
            
            // 验证更新结果
            setTimeout(() => {
              const updatedDevice = this.devices.find(d => d.id === data.deviceId);
              console.log(`验证更新 - 设备 ${device.ip} 当前进度:`, updatedDevice?.progress);
            }, 100);
          } catch (error) {
            console.error('处理设备测试进度更新失败:', error);
          }
        });
        
        console.log('IPC监听器注册完成');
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
      // 编辑设备（填充表单数据）
      editDevice(device) {
        this.deviceForm = {
          id: device.id,
          ip: device.ip,
          port: Number(device.port),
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
      
      // 关闭弹窗并重置表单
      handleCloseModal() {
        this.deviceForm = { ip: '', port: null, batch: '' };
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
      
      // 查看测试进度
      viewTestProgress() {
        this.$message.info('查看测试进度功能待实现');
      },
      
      // 导出测试结果
      exportTestResult() {
        this.$message.info('导出测试结果功能待实现');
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
      }
      
    }
  });
});