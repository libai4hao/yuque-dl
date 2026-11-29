import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { TestTools } from './helpers/TestTools'
import { server } from './mocks/server'
import { main } from '../src/index'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'


let testTools: TestTools

describe('main', () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' })
  })
  afterAll(() => server.close())

  beforeEach(() => {
    testTools = new TestTools()
  })

  afterEach(() => {
    testTools.cleanup()
    server.resetHandlers()
  })
  it('should work', async () => {
    await main('https://www.yuque.com/yuque/base1', {
      distDir: testTools.cwd,
      ignoreImg: false,
      toc: false,
      ignoreAttachments: false,
      incremental: false,
      convertMarkdownVideoLinks: false,
      hideFooter: false
    })
    const summaryPath = path.join(testTools.cwd, '知识库TEST1/index.md')
    expect(readFileSync(summaryPath).toString()).toMatchSnapshot()
    const doc2 = path.join(testTools.cwd, '知识库TEST1/Title2_003/文档2_004.md')
    expect(readFileSync(doc2).toString()).toMatchSnapshot()
    const progressJSON = path.join(testTools.cwd, '知识库TEST1/progress.json')
    expect(readFileSync(progressJSON).toString()).toMatchSnapshot()
    let doc1Data = readFileSync(path.join(testTools.cwd, '知识库TEST1/Title1_001/文档1_002.md')).toString()
    doc1Data = doc1Data.replace(/\.\/img.*?-(\d{6})\./g, (match, random) => {
      return match.replace(random, '123456')
    })
    expect(doc1Data).toMatchSnapshot()
    const imgDir = path.join(testTools.cwd, '知识库TEST1/Title1_001/img/002')
    const imgList = readdirSync(imgDir)
    const img1 = path.join(testTools.cwd, `知识库TEST1/Title1_001/img/002/${imgList[0]}`)
    expect(readFileSync(img1).length).toBe(99892)
    const img2 = path.join(testTools.cwd, `知识库TEST1/Title1_001/img/002/${imgList[1]}`)
    expect(readFileSync(img2).length).toBe(81011)
  })
  it('should download when progress count matches but uuids differ', async () => {
    const bookPath = path.join(testTools.cwd, '知识库TEST1')
    mkdirSync(bookPath, { recursive: true })
    // 删一篇加一篇：progress.json 条目数与 toc 数量相等，但 uuid 已对不上
    const staleProgress = [1, 2, 3, 4].map(n => ({ toc: { uuid: `stale-${n}` }, time: 0 }))
    writeFileSync(path.join(bookPath, 'progress.json'), JSON.stringify(staleProgress))
    await main('https://www.yuque.com/yuque/base1', {
      distDir: testTools.cwd,
      ignoreImg: true,
      toc: false,
      ignoreAttachments: true,
      incremental: false,
      convertMarkdownVideoLinks: false,
      hideFooter: false
    })
    const doc1 = path.join(bookPath, 'Title1_001/文档1_002.md')
    expect(existsSync(doc1)).toBe(true)
    const progress = JSON.parse(readFileSync(path.join(bookPath, 'progress.json')).toString())
    expect(progress.map((item: { toc: { uuid: string } }) => item.toc.uuid)).toContain('002')
  })
})
