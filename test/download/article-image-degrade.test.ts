import path from 'node:path'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TestTools } from '../helpers/TestTools'

vi.mock('../../src/api', () => ({
  getDocsMdData: vi.fn(async (_params: any, isMd = true) => ({
    httpStatus: 200,
    apiUrl: 'https://www.yuque.com/api/docs/one',
    response: {
      data: isMd
        ? {
            type: 'DOC',
            sourcecode: '# 标题\n\n![](https://cdn.example.com/a.png)\n',
            content_updated_at: '2025-01-01T00:00:00.000Z'
          }
        : { content: '' }
    }
  }))
}))

// 模拟图片下载全部失败（如签名 key 轮换后 403）
vi.mock('pull-md-img', () => ({
  default: {
    run: vi.fn(async (md: string) => ({
      data: md,
      errorInfo: [{ url: 'https://cdn.example.com/a.png', error: new Error('403 Forbidden') }]
    }))
  }
}))

const { downloadArticle } = await import('../../src/download/article')

let testTools: TestTools

describe('downloadArticle 图片失败降级', () => {
  beforeEach(() => {
    testTools = new TestTools()
  })
  afterEach(() => {
    testTools.cleanup()
  })

  it('不抛出错误，正文按远程链接落盘，并返回未本地化张数', async () => {
    const saveFilePath = path.join(testTools.cwd, 'one.md')
    const res = await downloadArticle({
      articleInfo: {
        savePath: testTools.cwd,
        saveFilePath,
        host: 'https://www.yuque.com',
        uuid: 'img-failed-uuid',
        articleTitle: '标题',
        articleUrl: 'https://www.yuque.com/yuque/base1/one',
        itemUrl: 'one',
        bookId: 1111,
        imageServiceDomains: []
      } as any,
      progressBar: {
        pause: vi.fn(),
        continue: vi.fn()
      } as any,
      options: {
        token: 'token',
        key: 'key',
        hideFooter: true
      } as any,
      progressItem: { toc: { uuid: 'img-failed-uuid' } } as any
    })

    expect(res.imageFailedCount).toBe(1)
    const content = readFileSync(saveFilePath, 'utf8')
    expect(content).toContain('https://cdn.example.com/a.png')
    expect(content).not.toContain('./img/')
  })
})
