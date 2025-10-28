// 配置管理器模块
const { dict } = require('../db/db');

// 配置缓存对象
const configCache = {};

/**
 * 获取配置项
 * @param {string} key - 配置键名
 * @param {*} defaultValue - 默认值
 * @returns {Promise<*>} 配置值
 */
async function getConfig(key, defaultValue = null) {
  // 检查缓存中是否有值
  if (configCache[key] !== undefined) {
    return configCache[key];
  }
  
  try {
    // 从数据库获取配置
    const value = await dict.get(key);
    // 更新缓存
    configCache[key] = value !== null ? value : defaultValue;
    return configCache[key];
  } catch (error) {
    console.error(`获取配置 ${key} 失败:`, error);
    return defaultValue;
  }
}

/**
 * 设置配置项
 * @param {string} key - 配置键名
 * @param {*} value - 配置值
 * @param {string} description - 配置描述
 * @returns {Promise<boolean>} 是否设置成功
 */
async function setConfig(key, value, description = null) {
  try {
    await dict.set(key, value, description);
    // 更新缓存
    configCache[key] = value;
    return true;
  } catch (error) {
    console.error(`设置配置 ${key} 失败:`, error);
    return false;
  }
}

/**
 * 清除配置缓存（可选）
 */
function clearCache() {
  Object.keys(configCache).forEach(key => {
    delete configCache[key];
  });
}

// 导出常用配置的快捷方法
exports = module.exports = {
  getConfig,
  setConfig,
  clearCache,
  
  // 获取本机IP配置的快捷方法
  getLocalIP: async () => {
    return await getConfig('local_ip', '127.0.0.1');
  },
  
  // 设置本机IP配置的快捷方法
  setLocalIP: async (ip, description = '本机IP配置') => {
    return await setConfig('local_ip', ip, description);
  }
};
