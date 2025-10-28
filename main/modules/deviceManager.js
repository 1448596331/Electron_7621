const { ipcMain } = require('electron');
const logger = require('./logger');
const path = require('path');
const db = require('../db/db');
const communicator = require('./communicator');

// 保存所有活跃的TCP连接引用（仅用于程序退出时清理）
const activeConnections = new Map();

// 验证设备信息格式
function validateDeviceInfo(info) {
  // 移除IP为空的验证，因为前端已经处理
  // 只验证IP格式正确性（针对绕过前端验证的情况）
  if (info.ip && !isValidIpAddress(info.ip)) {
    return { valid: false, message: 'IP地址格式错误' };
  }
  
  // 移除端口为空的验证，因为前端已经处理
  // 只验证端口范围（针对绕过前端验证的情况）
  if (info.port && (isNaN(info.port) || info.port < 1 || info.port > 65535)) {
    return { valid: false, message: '端口号必须是1-65535的数字' };
  }
  
  return { valid: true };
}

// 辅助函数：检查IP地址格式是否有效
function isValidIpAddress(ip) {
  // 检查基本格式
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    return false;
  }
  
  // 检查每个段的数值范围
  const ipParts = ip.split('.');
  if (ipParts.length !== 4) {
    return false;
  }
  
  for (let i = 0; i < 4; i++) {
    const part = parseInt(ipParts[i], 10);
    if (isNaN(part) || part < 0 || part > 255) {
      return false;
    }
  }
  
  return true;
}

// 添加设备
async function addDevice(deviceInfo) {
  // 1. 验证信息
  const validation = validateDeviceInfo(deviceInfo);
  if (!validation.valid) throw new Error(validation.message);

  // 2. 先进行TCP连接检测
  const tcpStatus = await communicator.checkTcp(deviceInfo.ip, deviceInfo.port);

  // 3. 连接成功后保存到数据库（包含序列号/设备编码和TCP状态）
  const deviceId = await db.device.add({
    ...deviceInfo,
    tcpStatus: tcpStatus // 保存TCP状态
  });
  logger.info(`添加设备成功，ID: ${deviceId}`);

  try {
    // 如果有提供序列号，直接使用
    if (deviceInfo.device_code) {
      await db.device.updateDeviceCode(deviceId, deviceInfo.device_code);
      logger.info(`设备${deviceId}编码已更新: ${deviceInfo.device_code}`);
    } else {
      // 4. 发送获取设备信息的命令
      const deviceInfoResponse = await communicator.sendTcpMessage(
        deviceInfo.ip,
        deviceInfo.port,
        { "cmd": "GetDeviceBaseInfo" }
      );

      // 5. 提取deviceCode
      let deviceCode = null;
      if (deviceInfoResponse) {
        deviceCode = deviceInfoResponse.deviceCode || 
                     deviceInfoResponse.data?.deviceCode || null;
      }

      // 6. 更新设备编码
      if (deviceCode) {
        await db.device.updateDeviceCode(deviceId, deviceCode);
        logger.info(`设备${deviceId}编码已更新: ${deviceCode}`);
      }
    }
  } catch (error) {
    logger.error(`获取设备信息失败: ${error.message}`);
    // 继续执行，不影响设备添加
  }

  // 7. 更新设备状态
  await db.device.updateDeviceStatus(deviceId, tcpStatus);

  return deviceId;
}

// 检测设备连接状态
async function checkConnections(deviceId, deviceInfo) {
  // 检测TCP
  const tcpStatus = await communicator.checkTcp(deviceInfo.ip, deviceInfo.port);

  // 更新数据库状态
  await db.device.updateDeviceStatus(deviceId, tcpStatus);

  // 通知渲染进程状态更新
  ipcMain.emit('device:statusUpdated', null, {
    deviceId,
    tcpStatus
  });

  logger.info(`设备${deviceId}连接检测完成：TCP=${tcpStatus}`);
}

// 应用启动时一次性检测所有设备连接状态
async function checkAllDevicesOnStartup() {
  try {
    const allDevices = await db.device.getAll();
    
    // 并行检测所有设备
    const checkPromises = allDevices.map(async device => {
      try {
        await checkConnections(device.id, device);
      } catch (error) {
        logger.error(`检查设备${device.id}连接状态失败: ${error.message}`);
      }
    });
    
    await Promise.all(checkPromises);
    logger.info('所有设备启动时连接检测完成');
  } catch (error) {
    logger.error(`批量检查设备连接状态失败: ${error.message}`);
  }
}

// 断开所有活跃连接（用于程序退出时清理）
function disconnectAllConnections() {
  // 清理活跃连接引用
  if (activeConnections.size > 0) {
    logger.info(`正在清理${activeConnections.size}个活跃连接...`);
    activeConnections.forEach((socket, key) => {
      try {
        socket.destroy();
      } catch (error) {
        logger.error(`关闭连接失败 ${key}: ${error.message}`);
      }
    });
    activeConnections.clear();
    logger.info('所有连接已清理');
  }
}

// 获取所有设备
async function getAllDevices() {
  return await db.device.getAll();
}

// 分页获取设备
async function getDevicesByPage(page = 1, pageSize = 10) {
  // 获取设备列表
  const list = await db.device.getByPage(page, pageSize);
  
  // 获取设备总数（用于分页计算）
  const allDevices = await db.device.getAll();
  const total = allDevices.length;
  
  return {
    total: total,
    list: list
  };
}

// 更新设备信息
async function updateDevice(deviceInfo) {
  // 验证信息
  const validation = validateDeviceInfo(deviceInfo);
  if (!validation.valid) throw new Error(validation.message);
  
  // 确保设备ID存在
  if (!deviceInfo.id) {
    throw new Error('设备ID不能为空');
  }
  
  // 添加TCP连接校验
  const tcpStatus = await communicator.checkTcp(deviceInfo.ip, deviceInfo.port);
  if (!tcpStatus) {
    throw new Error('TCP连接失败，无法更新设备信息');
  }
  
  // 更新数据库中的设备信息
  const result = await db.device.updateDevice(deviceInfo);
  logger.info(`更新设备成功，ID: ${deviceInfo.id}`);
  
  // 更新设备状态
  await db.device.updateDeviceStatus(deviceInfo.id, tcpStatus);
  
  return result;
}

// 删除设备
async function deleteDevice(deviceId) {
  if (!deviceId) {
    throw new Error('设备ID不能为空');
  }
  
  // 从数据库中删除设备
  const result = await db.device.deleteDevice(deviceId);
  logger.info(`删除设备成功，ID: ${deviceId}`);
  
  return result;
}

// 批量添加设备
async function batchAddDevices(devices) {
  const results = { success: true, successCount: 0, failureCount: 0, failures: [] };
  
  // 并行处理所有设备的添加
  const promises = devices.map(async (device) => {
    try {
      // 调用添加设备方法，确保批次信息被正确传递
      await addDevice(device);
      results.successCount++;
    } catch (error) {
      results.failureCount++;
      results.failures.push({
        ip: device.ip,
        port: device.port,
        error: error.message || '添加失败'
      });
    }
  });
  
  // 等待所有设备处理完成
  await Promise.all(promises);
  
  // 如果有失败的设备，标记结果为部分成功
  if (results.failureCount > 0) {
    results.success = results.successCount > 0;
  }
  
  return results;
}

module.exports = {
  addDevice,
  batchAddDevices,
  getAllDevices,
  getDevicesByPage,
  checkConnections,
  updateDevice,
  deleteDevice,
  disconnectAllConnections,
  checkAllDevicesOnStartup
};