export declare namespace Attachments {
  interface IDownloadAttachments {
    mdData: string
    savePath: string
    attachmentsDir: string
    articleTitle: string
    token?: string
    key?: string
    ignoreAttachments?: boolean | string
    /** 知识库 host（自定义域企业版附件 URL 不在 *.yuque.com 下） */
    host?: string
  }

  interface IAttachmentsItem {
    fileName: string
    url: string
    rawMd: string
    currentFilePath: string
  }

}
