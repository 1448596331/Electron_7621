/**
 * 测试结果手动标定功能模块--属渲染进程
 */

class CalibrationManager {
  constructor(vueInstance) {
    this.vue = vueInstance;
    this.init();
  }

  init() {
    // 确保标定相关数据已存在，如果不存在则初始化
    if (this.vue.showCalibrationModal === undefined) {
      this.vue.showCalibrationModal = false;
    }
    if (this.vue.calibratingDevice === undefined) {
      this.vue.calibratingDevice = null;
    }
    if (this.vue.calibrationForm === undefined) {
      this.vue.calibrationForm = {
        testResult: 'fail', // 默认设为失败
        failureReason: '',
        failedComponents: []
      };
    }
  }

   // 处理测试结果单元格点击事件
async handleTestResultClick(device) {
  // 检查设备测试结果状态，只有在PASS或FAIL时才允许标定
  if (!device.testResult || device.testResult === 'running' || device.testResult === 'pending') {
    console.log(`设备 ${device.ip} 测试状态为 ${device.testResult}，不允许手动标定`);
    return; // 直接返回，不弹出标定弹窗
  }
  
  // 设置当前标定的设备
  this.vue.calibratingDevice = device;
  
  // 根据设备测试结果设置默认值
  let defaultTestResult = 'fail'; // 默认设为失败
  let showFailureFields = false; // 默认不显示失败相关字段
  
  if (device.testResult === 'pass') {
    defaultTestResult = 'pass'; // 如果设备状态是PASS，默认选择通过
    showFailureFields = false; // 不显示失败相关字段
  } else if (device.testResult === 'fail') {
    defaultTestResult = 'fail'; // 如果设备状态是FAIL，默认选择失败
    showFailureFields = true; // 显示失败相关字段
  }
  
  // 重置标定表单
  this.vue.calibrationForm = {
    testResult: defaultTestResult,
    failureReason: '',
    failedComponents: [],
    remark: ''
  };
  
  try {
    // 获取已标定的测试结果详情
    const result = await window.electronAPI.getTestResultDetail(device.id);
    if (result && result.success) {
      const detail = result.detail;
      
      // 反显已标定的测试结果
      if (detail) {
        this.vue.calibrationForm.testResult = detail.testResult || defaultTestResult;
        
        // 只有当测试结果为失败时才反显失败相关字段
        if (detail.testResult === 'fail') {
          // 反显失败原因
          this.vue.calibrationForm.failureReason = detail.failureReason || '';
          
          // 反显故障器件（将枚举值转换为组件名称）
          if (detail.faultyComponents && Array.isArray(detail.faultyComponents)) {
            this.vue.calibrationForm.failedComponents = detail.faultyComponents.map(enumValue => 
              this.getComponentNameFromEnum(enumValue)
            ).filter(name => name); // 过滤掉无效的枚举值
          }
          
          // 反显备注（如果有的话）
          this.vue.calibrationForm.remark = detail.remark || '';
        }
      }
    }
  } catch (error) {
    console.error('获取测试结果详情失败:', error);
    // 如果获取失败，根据设备当前状态设置默认值
    this.vue.calibrationForm.testResult = defaultTestResult;
  }
  
  // 显示标定弹窗
  this.vue.showCalibrationModal = true;
  
  console.log(`设备 ${device.ip} 测试状态为 ${device.testResult}，允许手动标定，默认选择：${defaultTestResult}`);
}

// 确认标定结果
async confirmCalibration() {
  // 修复：使用Vue数据绑定而不是DOM操作
  const testResult = this.vue.calibrationForm.testResult;
  let failureReason = this.vue.calibrationForm.failureReason || '';
  let faultyComponentNames = this.vue.calibrationForm.failedComponents || [];
  let remark = this.vue.calibrationForm.remark || '';
  
  // 修复：使用当前标定的设备ID
  const deviceId = this.vue.calibratingDevice ? this.vue.calibratingDevice.id : null;
  
  if (!deviceId) {
    this.vue.$message.error('未找到设备ID，无法保存标定结果');
    return;
  }
  
 try {
    // 修复：如果测试结果为"通过"，不传递失败相关字段（传递null）
    let finalFailureReason = failureReason;
    let finalFaultyComponents = faultyComponentNames.map(name => 
      this.getComponentEnumFromName(name)
    ).filter(enumValue => enumValue !== -1);
    let finalRemark = remark;
    
    // 修复：只有当用户明确选择"通过"且没有勾选故障器件时，才清空故障相关字段
    if (testResult === 'pass' && (!faultyComponentNames || faultyComponentNames.length === 0)) {
    // 测试结果为通过且没有勾选故障器件时，清空相关字段
    finalFailureReason = null;
    finalFaultyComponents = null;
    finalRemark = null;
    } else if (testResult === 'pass' && faultyComponentNames && faultyComponentNames.length > 0) {
    // 测试结果为通过但用户勾选了故障器件，保留这些信息
    finalFailureReason = failureReason;
    finalFaultyComponents = faultyComponentNames.map(name => 
    this.getComponentEnumFromName(name)
    ).filter(enumValue => enumValue !== -1);
    finalRemark = remark;
    }
    
    // 修复：传递一个对象参数而不是多个独立参数
    const testResultData = {
      deviceId,
      testResult,
      failureReason: finalFailureReason,
      faultyComponents: finalFaultyComponents, // 存储枚举值数组或null
      remark: finalRemark
    };
    
    
    // 调用IPC更新测试结果
    const result = await window.electronAPI.updateTestResult(testResultData);
    
    if (result.success) {
      this.vue.$message.success('标定结果保存成功！');
      this.closeCalibrationModal();
      // 刷新设备列表显示最新结果
      if (window.refreshDeviceList) {
        window.refreshDeviceList();
      }
    } else {
      this.vue.$message.error('标定结果保存失败：' + result.error);
    }
  } catch (error) {
    console.error('保存标定结果失败:', error);
    this.vue.$message.error('保存标定结果失败：' + error.message);
  }
};
    
 

  // 关闭标定弹窗
  closeCalibrationModal() {
    this.vue.calibratingDevice = null;
    this.vue.calibrationForm = {
      testResult: 'fail', // 默认设为失败
      failureReason: '',
      failedComponents: []
    };
    this.vue.showCalibrationModal = false;
  }

  // 切换测试结果时的处理
  handleTestResultChange(value) {
    // 如果选择通过，清空失败相关字段
    if (value === 'pass') {
      this.vue.calibrationForm.failureReason = '';
      this.vue.calibrationForm.failedComponents = [];
    }
  }

  // 元器件选择处理 - 修复勾选问题
  handleComponentChange(component) {
    // 修复：移除原有的手动处理逻辑，让el-checkbox-group的v-model自动处理
    // 只需要记录日志用于调试
    console.log(`元器件选择变化: ${component}, 当前选中:`, this.vue.calibrationForm.failedComponents);
  }

    // 移除CommonJS导出，让类在全局作用域中可用
  // 这样可以通过script标签引入后直接使用
  // 在类中添加故障器件枚举映射方法
  getComponentEnumFromName(componentName) {
    const componentEnumMap = {
      'RJ45': 0,
      'Audio out': 1,
      'DSP': 2,
      'RS485': 3,
      'Mic': 4,
      'Audio in': 5,
      'Relay': 6
    };
    return componentEnumMap[componentName] !== undefined ? componentEnumMap[componentName] : -1;
  }

  // 在类中添加故障器件枚举反向映射方法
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
  }

  // 在初始化时加载已有的故障器件数据
  async loadDeviceCalibrationData(deviceId) {
    try {
      const result = await window.electronAPI.getTestResultDetail(deviceId);
      if (result && result.testResult === 'fail') {
        // 将枚举值转换回组件名称
        const componentNames = result.faultyComponents.map(enumValue => 
          this.getComponentNameFromEnum(enumValue)
        ).filter(name => name); // 过滤掉无效的枚举值
        
        this.vue.calibrationForm.failedComponents = componentNames;
        this.vue.calibrationForm.failureReason = result.failureReason || '';
      }
    } catch (error) {
      console.error('加载设备标定数据失败:', error);
    }
  }

  // 获取标定相关的数据
  getCalibrationData() {
    return {
      showCalibrationModal: this.vue.showCalibrationModal,
      calibratingDevice: this.vue.calibratingDevice,
      calibrationForm: this.vue.calibrationForm
    };
  }
}