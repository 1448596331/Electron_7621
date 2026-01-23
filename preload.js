const { contextBridge, ipcRenderer } = require('electron');

// 在electronAPI中添加串口配置相关API
contextBridge.exposeInMainWorld('electronAPI', {
  // 设备管理 - 添加缺失的方法
  addDevice: (deviceInfo) => ipcRenderer.invoke('device:add', deviceInfo),
  batchAddDevices: (devices) => ipcRenderer.invoke('device:batchAdd', devices),
  refreshDeviceList: () => ipcRenderer.invoke('refreshDeviceList'),
  getDevices: () => ipcRenderer.invoke('device:getAll'),
  // 添加分页获取设备的方法
  getDevicesByPage: (pagination) => ipcRenderer.invoke('device:getByPage', pagination),
  updateDevice: (deviceInfo) => ipcRenderer.invoke('device:update', deviceInfo),
  deleteDevice: (deviceId) => ipcRenderer.invoke('device:delete', deviceId),
  onTestDeviceProgress: (callback) => ipcRenderer.on('test:deviceProgress', callback),

  onTestDeviceComplete: (callback) => ipcRenderer.on('test:deviceComplete', callback),
  onTestBatchProgress: (callback) => ipcRenderer.on('test:batchProgress', callback),
  onTestBatchComplete: (callback) => ipcRenderer.on('test:batchComplete', callback),
  onTestResultUpdated: (callback) => ipcRenderer.on('test:resultUpdated', callback), // 新增
  onDeviceTestResultUpdated: (callback) => ipcRenderer.on('device:testResultUpdated', callback), // 新增
  
  // 添加批次相关API
  getBatches: () => ipcRenderer.invoke('batch:getAll'),
  
  // 设备发现相关API
  startDeviceDiscovery: () => ipcRenderer.invoke('device:startDiscovery'),
  stopDeviceDiscovery: () => ipcRenderer.invoke('device:stopDiscovery'),
  getDiscoveredDevices: () => ipcRenderer.invoke('device:getDiscoveredDevices'),
  onDiscoveryProgress: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('discovery:progress', listener);
    return () => ipcRenderer.removeListener('discovery:progress', listener);
  },

  //本机IP配置相关API
  // 获取本机IP
  getLocalIP: () => ipcRenderer.invoke('config:getLocalIP'),
  // 修改前本机IP
  setLocalIP: (ip) => ipcRenderer.invoke('config:setLocalIP', ip),
  

  // 系统配置相关API
  getNetworkInterfaces: () => ipcRenderer.invoke('system:getNetworkInterfaces'),
  getAvailablePorts: () => ipcRenderer.invoke('get-available-ports'),
  getSystemConfig: () => ipcRenderer.invoke('get-system-config'),
  saveSystemConfig: (config) => ipcRenderer.invoke('save-system-config', config),


  // 测试相关API - 新增
  startTest: (deviceIds) => ipcRenderer.invoke('test:start', deviceIds),
  startBatchTest: (deviceIds, testOrder, maxConcurrent) => ipcRenderer.invoke('test:startBatch', deviceIds, testOrder, maxConcurrent),
  getTestFunctions: () => ipcRenderer.invoke('test:getFunctions'),
  stopTest: () => ipcRenderer.invoke('test:stop'),
  
  // 测试进度监听
  onTestDeviceProgress: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('test:deviceProgress', listener);
    return () => ipcRenderer.removeListener('test:deviceProgress', listener);
  },

  // 设备测试完成事件监听 - 新增
  onTestDeviceComplete: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('test:deviceComplete', listener);
    return () => ipcRenderer.removeListener('test:deviceComplete', listener);
  },

  // 设备列表更新监听
  onDeviceListUpdated: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('deviceListUpdated', listener);
    return () => ipcRenderer.removeListener('deviceListUpdated', listener);
  },

  // 测试进度监听
    // 测试进度监听
    // 修正重复的onDeviceStatusUpdated定义
    onDeviceStatusUpdated: (callback) => {
      const listener = (event, data) => callback(event, data);
      ipcRenderer.on('device:statusUpdated', listener);  // 使用正确的事件名称
      return () => ipcRenderer.removeListener('device:statusUpdated', listener);
    },
  
  onTestBatchProgress: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('test:batchProgress', listener);
    return () => ipcRenderer.removeListener('test:batchProgress', listener);
  },
  
  onTestBatchComplete: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('test:batchComplete', listener);
    return () => ipcRenderer.removeListener('test:batchComplete', listener);
  },
  
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
  // 测试结果相关接口
  updateTestResult: (data) => ipcRenderer.invoke('device:updateTestResult', data),

  getTestResultDetail: (deviceId) => ipcRenderer.invoke('device:getTestResultDetail', deviceId),  // 获取测试结果详情

  // 在导出Excel功能API部分添加新方法
  // 导出Excel功能API
  exportDevicesToExcel: () => ipcRenderer.invoke('export:devicesToExcel'),
  // 添加导出选中设备的API
  exportSelectedDevicesToExcel: (deviceIds) => ipcRenderer.invoke('export:selectedDevices', deviceIds),
});