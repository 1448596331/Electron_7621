// 文件功能：管理设备信息导出到Excel功能
const fs = require('fs');
const path = require('path');
const { device } = require('../db/db');
const logger = require('./logger');

// 引入Excel处理库
let xlsx;
let xlsxStyle;
try {
  xlsx = require('xlsx');
  // 尝试加载xlsx-style库（用于高级样式设置）
  try {
    xlsxStyle = require('xlsx-style');
  } catch (error) {
    logger.warn('未安装xlsx-style库，将使用基础样式导出');
  }
} catch (error) {
  logger.warn('未安装xlsx库，请运行 npm install xlsx 来支持Excel导出功能');
}

/**
 * 确保导出文件夹存在
 * @param {string} exportDir - 导出目录路径
 * @returns {string} 确认存在的导出目录路径
 */
function ensureExportDir(exportDir) {
  if (!fs.existsSync(exportDir)) {
    try {
      fs.mkdirSync(exportDir, { recursive: true });
      logger.info(`成功创建导出文件夹: ${exportDir}`);
    } catch (error) {
      logger.error(`创建导出文件夹失败: ${error.message}`);
      throw new Error(`无法创建导出文件夹: ${error.message}`);
    }
  }
  return exportDir;
}

/**
 * 生成导出文件名（使用当前日期时间）
 * @returns {string} 导出文件名
 */
function generateExportFileName() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  
  return `${year}${month}${day}_${hours}${minutes}${seconds}`;
}

/**
 * 准备设备数据用于Excel导出
 * @param {Array} devices - 设备数据数组
 * @returns {Array} 处理后的设备数据数组
 */
function prepareDeviceData(devices) {
  return devices.map(device => ({
    'ID': device.id,
    'IP地址': device.ip,
    '端口号': device.port,
    '设备编码': device.device_code || ' ',
    '测试结果': translateTestResult(device.testResult),
    '失败原因': device.failure_reason || '',
    '故障器件': formatFaultyComponents(device.faulty_component),  //使用函数转换
    '备注': device.remark || '',
    '测试进度': `${device.progress || 0}%`,
    '最近一次测试时间': formatDate(device.last_test_time),
  }));
}

/**
 * 设置Excel表格样式
 * @param {Object} ws - 工作表对象
 * @param {Array} data - 数据数组
 */
function setExcelStyles(ws, data) {
  // 设置列宽（单位：字符宽度）
  ws['!cols'] = [
    { wch: 8 },  // ID
    { wch: 15 }, // IP地址
    { wch: 10 }, // 端口号
    { wch: 15 }, // 设备编码
    { wch: 12 }, // 测试结果
    { wch: 45 }, // 失败原因
    { wch: 20 }, // 故障器件
    { wch: 30 }, // 备注
    { wch: 12 }, // 测试进度
    { wch: 20 }, // 最后测试时间
  ];

  // 设置行高（单位：像素）
  ws['!rows'] = [
    { hpx: 30 }, // 标题行
    ...Array(data.length).fill({ hpx: 25 }) // 数据行
  ];

  // 如果xlsx-style库已安装，设置更高级的样式
  if (xlsxStyle) {
    // 设置单元格样式
    const range = xlsx.utils.decode_range(ws['!ref']);
    
    // 设置标题行样式
    for (let C = range.s.c; C <= range.e.c; ++C) {
      const cellAddress = xlsx.utils.encode_cell({ c: C, r: 0 });
      if (!ws[cellAddress]) continue;
      
      ws[cellAddress].s = {
        font: { bold: true, sz: 12, color: { rgb: '000000' } },
        fill: { fgColor: { rgb: 'CCCCCC' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: {
          top: { style: 'thin', color: { rgb: '000000' } },
          bottom: { style: 'thin', color: { rgb: '000000' } },
          left: { style: 'thin', color: { rgb: '000000' } },
          right: { style: 'thin', color: { rgb: '000000' } }
        }
      };
    }

    // 设置数据行样式
    for (let R = range.s.r + 1; R <= range.e.r; ++R) {
      for (let C = range.s.c; C <= range.e.c; ++C) {
        const cellAddress = xlsx.utils.encode_cell({ c: C, r: R });
        if (!ws[cellAddress]) continue;
        
        ws[cellAddress].s = {
          font: { sz: 11, color: { rgb: '000000' } },
          alignment: { horizontal: 'left', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: 'CCCCCC' } },
            bottom: { style: 'thin', color: { rgb: 'CCCCCC' } },
            left: { style: 'thin', color: { rgb: 'CCCCCC' } },
            right: { style: 'thin', color: { rgb: 'CCCCCC' } }
          }
        };
      }
    }
  }
}

/**
 * 导出所有设备信息到Excel文件
 * @returns {Promise<string>} 导出的文件路径
 */
async function exportDevicesToExcel() {
  try {
    // 检查xlsx库是否已安装
    if (!xlsx) {
      throw new Error('xlsx库未安装，请运行 npm install xlsx 来支持Excel导出功能');
    }
    
    // 1. 获取所有设备信息
    const devices = await device.getAll();
    logger.info(`开始导出所有${devices.length}台设备信息到Excel...`);
    
    // 2. 准备导出目录
    const appRoot = path.resolve(__dirname, '../../');
    const reportDir = path.join(appRoot, 'Test_Report');
    ensureExportDir(reportDir);
    
    // 3. 准备文件名（包含时间戳）
    const timestamp = generateExportFileName();
    const filename = `测试报告导出_${timestamp}.xlsx`;
    const filepath = path.join(reportDir, filename);
    
    // 4. 准备Excel数据
    const excelData = prepareDeviceData(devices);
    
    // 5. 创建工作簿
    const ws = xlsx.utils.json_to_sheet(excelData);
    
    // 6. 设置表格样式
    setExcelStyles(ws, excelData);
    
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, '设备列表');
    
    // 7. 写入文件（根据是否安装xlsx-style选择不同的写入方法）
    if (xlsxStyle) {
      xlsxStyle.writeFile(wb, filepath);
    } else {
      xlsx.writeFile(wb, filepath);
    }
    
    logger.info(`设备信息已成功导出到: ${filepath}`);
    return filepath;
  } catch (error) {
    logger.error('导出设备信息到Excel时发生错误:', error);
    throw error;
  }
}

/**
 * 导出指定设备ID列表的设备信息到Excel
 * @param {Array<number>} deviceIds - 设备ID数组
 * @returns {Promise<Object>} 导出结果对象
 */
async function exportSelectedDevicesToExcel(deviceIds) {
  try {
    // 检查xlsx库是否已安装
    if (!xlsx) {
      throw new Error('xlsx库未安装，请运行 npm install xlsx 来支持Excel导出功能');
    }
    
    if (!deviceIds || deviceIds.length === 0) {
      return {
        success: false,
        message: '未指定要导出的设备',
        filePath: null
      };
    }
    
    // 获取软件根目录
    const appRoot = path.resolve(__dirname, '../../');
    const exportDir = path.join(appRoot, 'Test_Report');
    
    // 确保导出文件夹存在
    ensureExportDir(exportDir);
    
    // 获取所有设备，然后过滤出指定ID的设备
    logger.info(`开始导出指定的${deviceIds.length}台设备信息到Excel...`);
    const allDevices = await device.getAll();
    const selectedDevices = allDevices.filter(device => deviceIds.includes(device.id));
    
    if (selectedDevices.length === 0) {
      logger.info('没有找到指定的设备数据');
      return {
        success: false,
        message: '没有找到指定的设备数据',
        filePath: null
      };
    }
    
    // 准备导出数据
    const exportData = prepareDeviceData(selectedDevices);
    
    // 创建工作簿和工作表
    const ws = xlsx.utils.json_to_sheet(exportData);
    
    // 设置表格样式
    setExcelStyles(ws, exportData);
    
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, '设备信息');
    
    // 生成文件名并保存文件
    const timestamp = generateExportFileName();
    const fileName = `设备信息_选中_${timestamp}.xlsx`;
    const filePath = path.join(exportDir, fileName);
    
    // 根据是否安装xlsx-style选择不同的写入方法
    if (xlsxStyle) {
      xlsxStyle.writeFile(wb, filePath);
    } else {
      xlsx.writeFile(wb, filePath);
    }
    
    logger.info(`指定设备信息成功导出到: ${filePath}`);
    
    return {
      success: true,
      message: `成功导出${selectedDevices.length}台设备信息`,
      filePath: filePath,
      fileName: fileName,
      deviceCount: selectedDevices.length
    };
  } catch (error) {
    logger.error(`导出指定设备信息失败: ${error.message}`);
    return {
      success: false,
      message: `导出失败: ${error.message}`,
      error: error.message,
      filePath: null
    };
  }
}

// 辅助函数：翻译测试结果
function translateTestResult(result) {
  const resultMap = {
    'pass': '通过',
    'fail': '失败',
    'running': '测试中',
    'pending': '待测试'
  };
  return resultMap[result] || result || '待测试';
}

function translateFaultyComponent(component) {
  const componentMap = {
      0: 'RJ45',
      1: 'Audio out',
      2: 'DSP',
      3: 'RS485',
      4: 'Mic',
      5: 'Audio in',
      6: 'Relay'
        };
  return componentMap[component] || component || '';
  }


  // 添加：将故障器件JSON字符串转换为可读名称列表
function formatFaultyComponents(faultyComponentStr) {
  if (!faultyComponentStr) return '';
  
  try {
    // 解析JSON字符串为数组
    const enumValues = JSON.parse(faultyComponentStr);
    if (!Array.isArray(enumValues)) return '';
    
    // 将每个枚举值转换为可读名称并过滤空值
    const componentNames = enumValues
      .map(value => translateFaultyComponent(value))
      .filter(name => name);
    
    // 用逗号连接组件名称
    return componentNames.join('、');
  } catch (error) {
    logger.warn('解析故障器件数据失败:', error.message);
    return '';
  }
}

// 辅助函数：格式化日期
function formatDate(dateString) {
  if (!dateString) return '';
  try {
    const date = new Date(dateString);
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch (error) {
    return dateString;
  }
}

module.exports = {
  exportDevicesToExcel,
  exportSelectedDevicesToExcel,
  ensureExportDir,
  checkXlsxInstalled: () => !!xlsx
};