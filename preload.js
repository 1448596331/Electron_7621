const { contextBridge, ipcRenderer } = require('electron');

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
  // 修改前
  setLocalIP: (ip) => ipcRenderer.invoke('config:setLocalIP', ip),
  
  // 修改后
  setLocalIP: (ip) => ipcRenderer.invoke('config:setLocalIP', { ip }),
  //获取网络接口 - 修复通道名
  getNetworkInterfaces: () => ipcRenderer.invoke('system:getNetworkInterfaces'),


  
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

  // 设备列表更新监听
  onDeviceListUpdated: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('deviceListUpdated', listener);
    return () => ipcRenderer.removeListener('deviceListUpdated', listener);
  },


  // 测试进度监听
    onDeviceStatusUpdated: (callback) => {
    const listener = (event, data) => callback(event, data);
    ipcRenderer.on('test:deviceStatusUpdated', listener);
    return () => ipcRenderer.removeListener('test:deviceStatusUpdated', listener);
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

});






