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
        testResult: 'pass',
        failureReason: '',
        failedComponents: []
      };
    }
  }

  // 处理测试结果单元格点击事件
  handleTestResultClick(device) {
    // 只有测试进度为100%的设备才能进行标定
    if (device.progress !== 100) {
      this.vue.$message.warning('该设备测试未完成，无法进行标定');
      return;
    }

    // 设置当前标定的设备
    this.vue.calibratingDevice = device;
    
    // 根据当前测试结果设置默认选项
    this.vue.calibrationForm.testResult = device.testResult === 'fail' ? 'fail' : 'pass';
    this.vue.calibrationForm.failureReason = '';
    this.vue.calibrationForm.failedComponents = [];
    
    // 显示标定弹窗
    this.vue.showCalibrationModal = true;
  }

  // 确认标定结果
  async confirmCalibration() {
    if (!this.vue.calibratingDevice) {
      this.vue.$message.error('未找到要标定的设备');
      return;
    }

    try {
      // 更新测试结果到数据库
      const result = await window.electronAPI.updateTestResult({
        deviceId: this.vue.calibratingDevice.id,
        testResult: this.vue.calibrationForm.testResult
      });

      if (result.success) {
        this.vue.$message.success('测试结果标定成功');
        
        // 更新本地设备列表中的测试结果
        const deviceIndex = this.vue.devices.findIndex(d => d.id === this.vue.calibratingDevice.id);
        if (deviceIndex !== -1) {
          this.vue.devices[deviceIndex].testResult = this.vue.calibrationForm.testResult;
          // 强制更新视图
          this.vue.$set(this.vue.devices, deviceIndex, { ...this.vue.devices[deviceIndex] });
        }
        
        // 关闭弹窗
        this.closeCalibrationModal();
      } else {
        this.vue.$message.error(`标定失败：${result.error}`);
      }
    } catch (error) {
      console.error('标定测试结果失败:', error);
      this.vue.$message.error('标定失败，请重试');
    }
  }

  // 关闭标定弹窗
  closeCalibrationModal() {
    this.vue.calibratingDevice = null;
    this.vue.calibrationForm = {
      testResult: 'pass',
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

  // 元器件选择处理
  handleComponentChange(component) {
    const index = this.vue.calibrationForm.failedComponents.indexOf(component);
    if (index > -1) {
      this.vue.calibrationForm.failedComponents.splice(index, 1);
    } else {
      this.vue.calibrationForm.failedComponents.push(component);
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

// 移除CommonJS导出，让类在全局作用域中可用
// 这样可以通过script标签引入后直接使用