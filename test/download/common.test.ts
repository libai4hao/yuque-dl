import path from 'node:path'
import fs from 'node:fs'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { HttpResponse, http } from 'msw'
import { TestTools } from '../helpers/TestTools'
import { downloadFile } from '../../src/download/common'
import { server } from '../mocks/server'

let testTools: TestTools

describe('downloadFile', () => {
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

  // 重定向到登录页返回 200 html 时，流必须被销毁，否则 socket 挂起泄漏
  it('need-token 时销毁响应流', async () => {
    server.use(http.get('https://www.yuque.com/attachments/login.pdf', () => {
      return new HttpResponse('<html>login page</html>', {
        headers: { 'Content-Type': 'text/html' }
      })
    }))
    // msw 的响应流是 PassThrough 实例（这版 Node 的 PassThrough.prototype 自带匿名 destroy）
    const destroySpy = vi.spyOn(PassThrough.prototype, 'destroy')
    const savePath = path.join(testTools.cwd, 'login.pdf')
    await expect(downloadFile({
      fileUrl: 'https://www.yuque.com/attachments/login.pdf',
      savePath,
      fileName: 'login.pdf'
    })).rejects.toThrow(/need token/)
    expect(destroySpy).toHaveBeenCalled()
    expect(fs.existsSync(`${savePath}.part`)).toBe(false)
    destroySpy.mockRestore()
  })

  // axios timeout 只覆盖到响应头：body 停滞不结束会永久挂起，需按空闲时间兜底
  it('body 停滞时按 idleTimeout 超时并清理 .part', async () => {
    server.use(http.get('https://www.yuque.com/attachments/stall.pdf', () => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('partial data'))
          // 永不 close，模拟响应体中途停滞
        }
      })
      return new HttpResponse(body, { headers: { 'Content-Type': 'application/pdf' } })
    }))
    const savePath = path.join(testTools.cwd, 'stall.pdf')
    await expect(downloadFile({
      fileUrl: 'https://www.yuque.com/attachments/stall.pdf',
      savePath,
      fileName: 'stall.pdf',
      idleTimeout: 300
    })).rejects.toThrow(/超时|timeout/i)
    expect(fs.existsSync(`${savePath}.part`)).toBe(false)
    expect(fs.existsSync(savePath)).toBe(false)
  })
})
