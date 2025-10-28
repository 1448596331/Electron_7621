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