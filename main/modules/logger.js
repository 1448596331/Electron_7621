const { format } = require('util');
const os = require('os');

// 检测系统编码并设置合适的编码处理方式
const isWindows = os.platform() === 'win32';

/**
 * 安全处理字符串，确保中文正常显示，解决乱码问题
 * @param {any} input - 要处理的输入内容
 * @returns {string} 处理后的安全字符串
 */
function safeStringify(input) {
  try {
    if (typeof input === 'string') {
      // 对Windows系统进行额外的编码处理
      return isWindows ? Buffer.from(input, 'utf8').toString('utf8') : input;
    }
    // 对于对象，使用replacer确保特殊类型正确序列化
    return JSON.stringify(input, (key, value) => {
      if (value instanceof Error) {
        return {
          message: value.message,
          stack: value.stack,
          name: value.name
        };
      }
      return value;
    }, 2);
  } catch (error) {
    return `[日志序列化失败] ${String(input)}`;
  }
}

/**
 * 获取格式化的时间戳（带毫秒）
 * @returns {string} 格式化的时间字符串
 */
function getTimestamp() {
  const now = new Date();
  const date = now.toISOString().split('T')[0];
  const time = now.toTimeString().split(' ')[0];
  const ms = now.getMilliseconds().toString().padStart(3, '0');
  return `${date} ${time}.${ms}`;
}

/**
 * 日志输出的主函数
 * @param {string} level - 日志级别
 * @param {any} message - 日志消息
 * @param {any[]} args - 额外参数
 */
function log(level, message, ...args) {
  const levelMap = {
    info: { color: '\x1b[32m', method: console.log },    // 绿色
    error: { color: '\x1b[31m', method: console.error },  // 红色
    debug: { color: '\x1b[36m', method: console.debug },  // 青色
    warn: { color: '\x1b[33m', method: console.warn }     // 黄色
  };

  const { color, method } = levelMap[level] || { color: '', method: console.log };
  const resetColor = '\x1b[0m';
  const timestamp = getTimestamp();
  
  // 处理消息和参数
  const formattedMessage = format(safeStringify(message), ...args.map(arg => 
    typeof arg === 'object' ? safeStringify(arg) : arg
  ));

  // 带颜色输出（生产环境可关闭）
  const logMessage = process.env.NODE_ENV === 'production'
    ? `[${timestamp}] [${level.toUpperCase()}] ${formattedMessage}`
    : `${color}[${timestamp}] [${level.toUpperCase()}] ${formattedMessage}${resetColor}`;

  method(logMessage);
}

// 公开的日志方法
module.exports = {
  /**
   * 信息级日志
   * @param {any} message - 日志消息
   * @param {...any} args - 额外参数
   */
  info: (message, ...args) => log('info', message, ...args),
  
  /**
   * 错误级日志
   * @param {any} message - 日志消息
   * @param {...any} args - 额外参数
   */
  error: (message, ...args) => log('error', message, ...args),
  
  /**
   * 调试级日志
   * @param {any} message - 日志消息
   * @param {...any} args - 额外参数
   */
  debug: (message, ...args) => {
    // 仅在开发环境输出调试日志
    if (process.env.NODE_ENV !== 'production') {
      log('debug', message, ...args);
    }
  },
  
  /**
   * 警告级日志
   * @param {any} message - 日志消息
   * @param {...any} args - 额外参数
   */
  warn: (message, ...args) => log('warn', message, ...args)
};
