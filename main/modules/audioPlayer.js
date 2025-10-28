/**
 * 音频播放管理器模块
 * 功能：跨平台音频文件播放，支持Windows、macOS、Linux
 */

const fs = require('fs');
const path = require('path');
const player = require('play-sound')();
const logger = require('./logger');

class AudioPlayer {
  constructor() {
    this.isPlaying = false;
    this.currentProcess = null;
  }

  /**
   * 获取最新的录音文件
   * @param {string} recordDir - 录音文件目录路径
   * @returns {string|null} 最新录音文件的完整路径
   */
  //获取
  getLatestRecordFile(recordDir = null) {
    const defaultRecordDir = path.join(__dirname, '..', '..', 'MicRecord');
    const targetDir = recordDir || defaultRecordDir;
    
    try {
      // 确保目录存在
      if (!fs.existsSync(targetDir)) {
        logger.warn(`录音目录不存在: ${targetDir}`);
        return null;
      }
      
      // 读取目录中的所有音频文件
      const files = fs.readdirSync(targetDir)
        .filter(file => {
          const ext = path.extname(file).toLowerCase();
          return ['.mp3', '.wav', '.m4a', '.aac', '.ogg'].includes(ext);
        })
        .map(file => {
          const filePath = path.join(targetDir, file);
          const stats = fs.statSync(filePath);
          return {
            name: file,
            path: filePath,
            mtime: stats.mtime,
            size: stats.size
          };
        })
        .sort((a, b) => b.mtime - a.mtime); // 按修改时间倒序排列
      
      if (files.length === 0) {
        logger.warn(`录音目录中没有找到音频文件: ${targetDir}`);
        return null;
      }
      
      const latestFile = files[0];
      logger.info(`找到最新录音文件: ${latestFile.name} (${latestFile.size} bytes, 修改时间: ${latestFile.mtime})`);
      
      // 检查文件是否可读
      try {
        fs.accessSync(latestFile.path, fs.constants.R_OK);
        return latestFile.path;
      } catch (error) {
        logger.error(`录音文件不可读: ${latestFile.path}`, error);
        return null;
      }
      
    } catch (error) {
      logger.error('获取录音文件失败:', error);
      return null;
    }
  }

  /**
   * 播放音频文件
   * @param {string} filePath - 音频文件路径
   * @param {number} duration - 播放时长（毫秒），默认5000ms
   * @returns {Promise<void>}
   */
  async playFile(filePath, duration = 5000) {
    return new Promise((resolve, reject) => {
      if (!filePath || !fs.existsSync(filePath)) {
        reject(new Error(`音频文件不存在: ${filePath}`));
        return;
      }
      
      if (this.isPlaying) {
        reject(new Error('当前已有音频正在播放，请等待播放完成'));
        return;
      }
      
      this.isPlaying = true;
      logger.info(`开始播放音频文件: ${filePath}, 持续时间: ${duration}ms`);
      
      // 使用play-sound播放音频
      this.currentProcess = player.play(filePath, (error) => {
        this.isPlaying = false;
        this.currentProcess = null;
        
        if (error) {
          logger.error('音频播放失败:', error);
          reject(error);
        } else {
          logger.info('音频播放完成');
          resolve();
        }
      });
      
      // 处理播放器错误
      this.currentProcess.on('error', (error) => {
        this.isPlaying = false;
        this.currentProcess = null;
        logger.error('音频播放器错误:', error);
        reject(error);
      });
      
      // 设置播放时长限制
      setTimeout(() => {
        if (this.isPlaying && this.currentProcess && this.currentProcess.kill) {
          logger.info(`播放${duration}ms后停止音频`);
          this.currentProcess.kill();
          this.isPlaying = false;
          this.currentProcess = null;
          resolve();
        }
      }, duration);
    });
  }

  /**
   * 停止当前播放
   */
  stop() {
    if (this.isPlaying && this.currentProcess && this.currentProcess.kill) {
      logger.info('停止当前音频播放');
      this.currentProcess.kill();
      this.isPlaying = false;
      this.currentProcess = null;
    }
  }

  /**
   * 检查是否正在播放
   * @returns {boolean}
   */
  isAudioPlaying() {
    return this.isPlaying;
  }

  /**
   * 清空录音文件目录
   * @param {string} recordDir - 录音文件目录路径
   * @returns {Promise<{success: boolean, deleted: number, error?: string}>}
   */
  async clearRecordFiles(recordDir = null) {
    const defaultRecordDir = path.join(__dirname, '..', '..', 'MicRecord');
    const targetDir = recordDir || defaultRecordDir;
    
    try {
      if (!fs.existsSync(targetDir)) {
        logger.info('录音目录不存在，无需清空');
        return { success: true, deleted: 0 };
      }
      
      const files = fs.readdirSync(targetDir)
        .filter(file => {
          const ext = path.extname(file).toLowerCase();
          return ['.mp3', '.wav', '.m4a', '.aac', '.ogg'].includes(ext);
        });
      
      let deletedCount = 0;
      
      for (const file of files) {
        const filePath = path.join(targetDir, file);
        try {
          fs.unlinkSync(filePath);
          logger.info(`删除录音文件: ${file}`);
          deletedCount++;
        } catch (error) {
          logger.error(`删除录音文件失败: ${file}`, error);
        }
      }
      
      logger.info(`清空录音文件完成，共删除 ${deletedCount} 个文件`);
      return { success: true, deleted: deletedCount };
      
    } catch (error) {
      logger.error('清空录音文件失败:', error);
      return { success: false, error: error.message, deleted: 0 };
    }
  }

  /**
   * 获取支持的音频格式
   * @returns {string[]} 支持的音频格式扩展名数组
   */
  getSupportedFormats() {
    return ['.mp3', '.wav', '.m4a', '.aac', '.ogg'];
  }

  /**
   * 检查音频文件是否可播放
   * @param {string} filePath - 音频文件路径
   * @returns {boolean}
   */
  isPlayable(filePath) {
    if (!filePath || !fs.existsSync(filePath)) {
      return false;
    }
    
    const ext = path.extname(filePath).toLowerCase();
    const supportedFormats = this.getSupportedFormats();
    
    if (!supportedFormats.includes(ext)) {
      return false;
    }
    
    try {
      fs.accessSync(filePath, fs.constants.R_OK);
      return true;
    } catch (error) {
      return false;
    }
  }
}

// 创建单例实例
const audioPlayer = new AudioPlayer();

module.exports = audioPlayer;
