// 设备管理：批量添加设备
ipcMain.handle('device:batchAdd', async (event, devices) => {
  try {
    console.log('批量添加设备:', devices.length);
    
    if (!devices || !Array.isArray(devices) || devices.length === 0) {
      return { success: false, error: '请选择要添加的设备' };
    }
    
    const results = await deviceManager.batchAddDevices(devices);
    return results;
  } catch (error) {
    console.error('批量添加设备失败:', error);
    return { success: false, error: error.message };
  }
});