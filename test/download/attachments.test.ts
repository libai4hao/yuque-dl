import path from 'node:path'
import fs from 'node:fs'
import { readFileSync } from 'node:fs'
import { describe, expect, it, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { HttpResponse, http } from 'msw'
import { TestTools } from '../helpers/TestTools'
import { downloadAttachments } from '../../src/download/attachments'
import { server } from '../mocks/server'

let testTools: TestTools

describe('downloadAttachments', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' })
  })
  afterAll(() => server.close())

  beforeEach(() => {
    testTools = new TestTools()
  })

  afterEach(() => {
    server.resetHandlers()
    testTools.cleanup()
  })

  it('should work', async () => {
    const mdData = '# test \n\n[test.pdf](https://www.yuque.com/attachments/test.pdf)\n'
    const params = {
      mdData,
      savePath: testTools.cwd,
      attachmentsDir: './attachments/123456789',
      articleTitle: 'test'
    }
    const resData = await downloadAttachments(params)
    expect(readFileSync(path.join(testTools.cwd, params.attachmentsDir, 'test.pdf')).length).toBe(46219)
    expect(resData.mdData).toMatchSnapshot()
  })

  // 自定义域（如 yuque.antfin.com）的附件 URL 不在 *.yuque.com 下，也要能匹配下载
  it('should work with custom host', async () => {
    server.use(http.get('https://yuque.antfin.com/attachments/ent.pdf', () => {
      return new HttpResponse('ent-pdf-content', { headers: { 'Content-Type': 'application/pdf' } })
    }))
    const mdData = '# test \n\n[ent.pdf](https://yuque.antfin.com/attachments/ent.pdf)\n'
    const params = {
      mdData,
      savePath: testTools.cwd,
      attachmentsDir: './attachments/123456789',
      articleTitle: 'test',
      host: 'https://yuque.antfin.com'
    }
    const resData = await downloadAttachments(params)
    expect(readFileSync(path.join(testTools.cwd, params.attachmentsDir, 'ent.pdf'), 'utf-8')).toBe('ent-pdf-content')
    expect(resData.mdData).toContain('[附件: ent.pdf](./attachments/123456789/ent.pdf)')
  })

  it('attachments download error', async () => {
    const mdData = '# test \n\n[error.pdf](https://www.yuque.com/attachments/error.pdf)\n'
    const params = {
      mdData,
      savePath: testTools.cwd,
      attachmentsDir: './attachments/123456789',
      articleTitle: 'test'
    }
    const requestPromise =  downloadAttachments(params)
    await expect(requestPromise).rejects.toThrow(/Request failed with status code 404/g)
    // 失败时不应留下半截文件或 .part 临时文件，避免下次把残缺文件当成已下载
    const dir = path.join(testTools.cwd, params.attachmentsDir)
    expect(fs.existsSync(path.join(dir, 'error.pdf'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'error.pdf.part'))).toBe(false)
  })
})
