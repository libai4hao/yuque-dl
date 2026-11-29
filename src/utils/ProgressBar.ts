import fs from 'node:fs/promises'
import cliProgress from 'cli-progress'
import { logger } from './log'

import type { IProgress, IProgressItem } from '../types'

export class ProgressBar {
  bookPath: string = ''
  progressFilePath: string = ''
  progressInfo: IProgress = []
  curr: number = 0
  total: number = 0
  isDownloadInterrupted: boolean = false
  bar: cliProgress.SingleBar | null = null
  completePromise: Promise<void> | null = null
  incremental: boolean
  // 是否禁用 process.json 单文档下载时禁用
  disableProgressJSON: boolean

  constructor (bookPath: string, total: number, incremental = false, disableProgressJSON = false) {
    this.bookPath = bookPath
    this.progressFilePath = `${bookPath}/progress.json`
    this.total = total
    this.incremental = incremental
    this.disableProgressJSON = disableProgressJSON
  }

  async init() {
    this.progressInfo = this.disableProgressJSON ? [] : await this.getProgress()
    // 增量下载需把进度重置为0 然后每一篇文档重新检查一遍 update时间
    this.curr = this.incremental ? 0 : this.progressInfo.length
    // 可能出现增量下载
    if (this.curr === this.total) return
    if (this.curr > 0 && this.curr !== this.total && !this.incremental) {
      this.isDownloadInterrupted = true
      logger.info('根据上次数据继续断点下载')
    }

    this.bar = new cliProgress.SingleBar({
      format: 'Download [{bar}] {percentage}% | {value}/{total}',
      // hideCursor: true
    }, cliProgress.Presets.legacy)
    this.bar.start(this.total, this.curr)
  }

  async getProgress(): Promise<IProgress> {
    let progressInfo: IProgress = []
    try {
      const progressInfoStr = await fs.readFile(this.progressFilePath, {encoding: 'utf8'})
      progressInfo = JSON.parse(progressInfoStr)
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        await this.writeProgress([])
      } else {
        // JSON 损坏(进程中断、并发写)时不再静默当成空进度，先备份再告警
        const corruptPath = `${this.progressFilePath}.corrupt`
        try {
          await fs.rename(this.progressFilePath, corruptPath)
        } catch (renameErr) {
          logger.warn(`备份损坏的进度文件失败: ${renameErr.message}`)
        }
        logger.warn(`进度文件解析失败，已备份为 ${corruptPath}，本次按全新下载处理: ${err?.message ?? err}`)
        progressInfo = []
      }
    }
    return progressInfo
  }

  /** 原子写：先写临时文件再 rename，避免进程中断留下截断的 JSON */
  async writeProgress(progressInfo: IProgress) {
    if (this.disableProgressJSON) return
    const tmpPath = `${this.progressFilePath}.${process.pid}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(progressInfo), {encoding: 'utf8'})
    // Windows 上杀毒软件/索引服务短暂占用文件时 rename 会报 EPERM/EBUSY，重试几次
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fs.rename(tmpPath, this.progressFilePath)
        return
      } catch (err) {
        if (attempt === 2) throw err
        await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)))
      }
    }
  }

  async updateProgress(progressItem: IProgressItem, isSuccess: boolean) {
    // 数量与 progress.json 一致但 uuid 不一致（删一篇加一篇）时也会走到这里，不能早退，否则新文档进度不落盘
    this.curr = Math.min(this.curr + 1, this.total)
    // 成功才写入 progress.json 以便重新执行时重新下载
    if (isSuccess) {
      const uuid = progressItem.toc.uuid
      // 查找到已有数据则可能是更新文档的内容
      const findProgressItem = this.progressInfo.find(item => item.toc.uuid === uuid)
      if (findProgressItem) {
        // 非深赋值 主要是 时间等字段更新
        Object.assign(findProgressItem, progressItem)
      } else {
        this.progressInfo.push(progressItem)
      }
      if (!this.disableProgressJSON) {
        await this.writeProgress(this.progressInfo)
      }
    }
    if (this.bar) {
      this.bar.update(this.curr)
      if (this.curr >= this.total) {
        this.bar.stop()
        console.log('')
      }
    }
  }
  // 暂停进度条的打印
  pause () {
    if (this.bar) this.bar.stop()
  }
  // 继续进度条的打印
  continue() {
    this.clearLine(2)
    this.bar?.start(this.total, this.curr)
  }
  // 清理n行终端显示
  clearLine(line: number) {
    if (line <= 0) return
    if (typeof process?.stderr?.cursorTo !== 'function') return
    process.stderr.cursorTo(0)
    for (let i = 0; i< line;i++){
      process.stderr.moveCursor(0, -1)
      process.stderr.clearLine(1)
    }
  }
}