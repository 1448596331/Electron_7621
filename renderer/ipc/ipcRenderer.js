// renderer/ipc/ipcRenderer.js
// 功能：发送/接收IPC事件（渲染进程入口-IPC通信）
const { ipcRenderer } = require('electron');

// 设备发现相关API
window.electronAPI.startDeviceDiscovery = () => {
  return ipcRenderer.invoke('device:startDiscovery');
};

window.electronAPI.stopDeviceDiscovery = () => {
  return ipcRenderer.invoke('device:stopDiscovery');
};

window.electronAPI.getDiscoveredDevices = () => {
  return ipcRenderer.invoke('device:getDiscoveredDevices');
};

// 设备发现进度监听
window.electronAPI.onDiscoveryProgress = (callback) => {
  ipcRenderer.on('discovery:progress', callback);
};

// 移除监听器
window.electronAPI.removeDiscoveryProgressListener = (callback) => {
  ipcRenderer.removeListener('discovery:progress', callback);
};

// 设备管理相关API - 新增缺失的接口
window.electronAPI.addDevice = (deviceData) => {
  return ipcRenderer.invoke('device:add', deviceData);
};

window.electronAPI.batchAddDevices = (devicesData) => {
  return ipcRenderer.invoke('device:batchAdd', devicesData);
};

window.electronAPI.getBatches = () => {
  return ipcRenderer.invoke('batch:getAll');
};

window.electronAPI.refreshDeviceList = () => {
  return ipcRenderer.invoke('refreshDeviceList');
};

// 设备列表更新监听
window.electronAPI.onDeviceListUpdated = (callback) => {
  ipcRenderer.on('deviceListUpdated', callback);
};

// 测试进度相关API - 新增缺失的接口 ---监听器
window.electronAPI.onTestDeviceProgress = (callback) => {
  ipcRenderer.on('test:deviceProgress', callback);
};

window.electronAPI.onTestBatchProgress = (callback) => {
  ipcRenderer.on('test:batchProgress', callback);
};

window.electronAPI.onTestBatchComplete = (callback) => {
  ipcRenderer.on('test:batchComplete', callback);
};

// 移除测试进度监听器
window.electronAPI.removeAllListeners = (channel) => {
  ipcRenderer.removeAllListeners(channel);
};

// 设备管理相关API - 继续添加其他接口
window.electronAPI.getDevicesByPage = (pageInfo) => {
  return ipcRenderer.invoke('device:getByPage', pageInfo);
};

window.electronAPI.updateDevice = (deviceData) => {
  return ipcRenderer.invoke('device:update', deviceData);
};

window.electronAPI.deleteDevice = (deviceId) => {
  return ipcRenderer.invoke('device:delete', deviceId);
};

// 测试相关API
window.electronAPI.startTest = (deviceId) => {
  return ipcRenderer.invoke('test:start', deviceId);
};

window.electronAPI.startBatchTest = (deviceIds) => {
  return ipcRenderer.invoke('test:startBatch', deviceIds);
};


window.electronAPI.stopAllTests = () => {
  return ipcRenderer.invoke('test:stopAll');
};

window.electronAPI.stopTest = (deviceIds) => {
  return ipcRenderer.invoke('test:stop', deviceIds);
};

// 网络接口相关API
window.electronAPI.getNetworkInterfaces = () => {
  return ipcRenderer.invoke('network:getInterfaces');
};

window.electronAPI.getLocalIP = () => {
  return ipcRenderer.invoke('network:getLocalIP');
};

window.electronAPI.setLocalIP = (ipAddress) => {
  return ipcRenderer.invoke('network:setLocalIP', ipAddress);
};

// 测试结果标定相关API
window.electronAPI.updateTestResult = (testResultData) => {
  return ipcRenderer.invoke('device:updateTestResult', testResultData);   
};

window.electronAPI.getTestResultDetail = (deviceId) => {
  return ipcRenderer.invoke('device:getTestResultDetail', deviceId);   // 获取测试结果详情
};

// 导出选中设备信息到Excel
window.electronAPI.exportSelectedDevicesToExcel = (deviceIds) => {
  return ipcRenderer.invoke('export:selectedDevices', deviceIds);
};