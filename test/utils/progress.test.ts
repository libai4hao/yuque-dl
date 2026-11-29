import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ProgressBar } from '../../src/utils/ProgressBar'

let dir = ''

describe('ProgressBar 进度文件', () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'yuque-progress-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('写入是原子的，不残留临时文件', async () => {
    const bar = new ProgressBar(dir, 1)
    await bar.writeProgress([{ toc: { uuid: 'a' } } as any])

    const progressPath = path.join(dir, 'progress.json')
    expect(JSON.parse(readFileSync(progressPath, 'utf8'))).toHaveLength(1)
    expect(readdirSync(dir).filter(name => name.endsWith('.tmp'))).toHaveLength(0)
  })

  it('进度文件损坏时备份为 .corrupt 并按空进度处理', async () => {
    const progressPath = path.join(dir, 'progress.json')
    writeFileSync(progressPath, '{ not json', 'utf8')

    const bar = new ProgressBar(dir, 3)
    const progress = await bar.getProgress()

    expect(progress).toEqual([])
    expect(existsSync(`${progressPath}.corrupt`)).toBe(true)
  })

  it('失败文档不写入进度', async () => {
    const bar = new ProgressBar(dir, 2)
    await bar.updateProgress({ toc: { uuid: 'fail' } } as any, false)

    // 没有 init 时不会预建进度文件；失败也不应触发写入
    expect(existsSync(path.join(dir, 'progress.json'))).toBe(false)
  })
})
