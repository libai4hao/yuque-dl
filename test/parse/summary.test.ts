import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp } from 'node:fs/promises'
import { beforeEach, describe, expect, it } from 'vitest'
import Summary from '../../src/parse/Summary'

describe('Summary', () => {
  let bookPath: string
  beforeEach(async () => {
    bookPath = await mkdtemp(join(tmpdir(), 'yuque-summary-'))
  })

  it('should remove all whitespace from toc text', async () => {
    const summary = new Summary({
      bookPath,
      bookName: '测试书',
      uuidMap: new Map([
        ['uuid-1', {
          path: '目标文档.md',
          toc: { title: 'first second  third', uuid: 'uuid-1', type: 'link', parent_uuid: '', child_uuid: '', url: 'https://example.com/x' }
        } as any]
      ])
    })
    const md = await summary.genFile()
    expect(md).toContain('[firstsecondthird](https://example.com/x)')
  })
})
