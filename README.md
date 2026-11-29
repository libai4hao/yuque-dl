# yuque-dl

语雀知识库下载为本地markdown

> 本仓库是 [gxr404/yuque-dl](https://github.com/gxr404/yuque-dl) 的 fork（基于上游 1.0.87），
> 补了请求超时与重试、进度文件原子写、图片下载降级、失败退出码、文件名净化、
> 企业域 host 跟随等修复，改动细节见提交记录。
>
> 上游仓库没有声明开源许可证，本 fork 沿用该状态、未单独附加许可条款；
> 二次分发或商用前请自行确认与上游的授权情况。

![header](https://socialify.git.ci/gxr404/yuque-dl/image?description=1&descriptionEditable=%E8%AF%AD%E9%9B%80%E7%9F%A5%E8%AF%86%E5%BA%93%E4%B8%8B%E8%BD%BD&issues=1&logo=https%3A%2F%2Fraw.githubusercontent.com%2Fgxr404%2Fyuque-dl%2Fmain%2Fdocs%2Fassets%2Flogo.png&name=1&pattern=Circuit%20Board&pulls=1&stargazers=1&theme=Light)

## Prerequisite

- Node.js 18.4 or later

## Install

```bash
npm i -g yuque-dl
```

## Usage

```bash
$ yuque-dl --help

  Usage:
    $ yuque-dl <url>

  Commands:
    <url>                语雀知识库url
    batch <...urls>      批量下载多个知识库
    user                 下载当前账号的所有知识库
    doc <...urls>        下载单个或多个文档(必须指定-t参数)
    server <serverPath>  启动web服务

  For more info, run any command with the `--help` flag:
    $ yuque-dl --help
    $ yuque-dl doc --help
    $ yuque-dl server --help

  Options:
    -d, --distDir <dir>                  下载的目录
                                          └─ eg: -d download (默认值: download)
    -i, --ignoreImg                      忽略图片不下载 (默认值: false)
    --ignoreAttachments [fileExtension]  忽略附件, 可选带上忽略的附件文件后缀(多种后缀逗号分割)
                                          └─ eg: --ignoreAttachments mp4,pdf // 忽略后缀名mp4,pdf的附件
                                          └─ eg: --ignoreAttachments // 忽略所有附件 (默认值: false)
    -k, --key <key>                      语雀的cookie key， 默认是 "_yuque_session"， 在某些企业版本中 key 不一样
    -t, --token <token>                  语雀的cookie key 对应的值
    -p, --password <password>            公开密码访问的知识库/文档密码
    --toc                                是否输出文档toc目录 (默认值: false)
    --incremental                        开启增量下载[初次下载加不加该参数没区别] (默认值: false)
    --convertMarkdownVideoLinks          转化markdown视频链接为video标签 (默认值: false)
    --hideFooter                         是否禁用页脚显示[更新时间、原文地址...] (默认值: false)
    -h, --help                           显示帮助信息
    -v, --version                        显示当前版本
```

### Start

下载整个知识库

```bash
# url 为对应需要的知识库地址
yuque-dl "https://www.yuque.com/yuque/thyzgp"
```

下载知识库中指定文档

```bash
# 下载单个文档
yuque-dl doc "https://www.yuque.com/yuque/thyzgp/repository"

# 下载多个文档
yuque-dl doc "https://www.yuque.com/yuque/thyzgp/repository" "https://www.yuque.com/yuque/thyzgp/gbdfpb"
```

### 多知识库下载

下载当前账号的所有知识库

```bash
# 需要提供登录token，自动枚举并下载所有知识库
yuque-dl user -t "your_yuque_session_token"

# 指定输出目录
yuque-dl user -t "token" -d ./my-yuque-backup

# 企业自定义域需加 --host
yuque-dl user -t "token" --host https://yuque.company.com
```

> 必须带 -t 指定token；企业自定义域（非 yuque.com）还需 --host 指定域名


批量下载多个知识库

```bash
# 指定多个知识库URL批量下载
yuque-dl batch "https://www.yuque.com/yuque/eaghk3" "https://www.yuque.com/yuque/rdglqp"

# 搭配其他选项
yuque-dl batch "url1" "url2" -t "token" -d ./backup --hideFooter
```

## Example

![demo](https://github.com/gxr404/yuque-dl/assets/17134256/98fbbc81-91d4-47f8-9316-eb0ef060d6be)

## 其他场景

### 私有知识库

通过别人私有知识库 分享的链接，需使用`-t`添加token才能下载

```bash
yuque-dl "https://www.yuque.com/yuque/thyzgp" -t "abcd..."
```

[token的获取请看](./docs/GET_TOEKN.md)

### 企业私有服务

企业服务有自己的域名(黄色语雀logo)，非`yuque.com`结尾, 如`https://yuque.antfin.com/r/zone`

这种情况 token的key不唯一, 不一定是为`_yuque_session` 需用户使用 `-k` 指定 token的key,`-t` 指定 token的值。

`user` 子命令下载全部知识库时同样需要加 `--host`，如 `yuque-dl user -t "token" --host https://yuque.antfin.com`。

至于`key`具体是什么只能靠用户自己在 `浏览器Devtools-> Application -> Cookies` 里找了🤔

### 公开密码访问的知识库

> [!WARNING]
> 下载"公开密码访问的知识库" 前提是需要知道别人设置的密码，输入密码后拿cookie进行下载，**无法做到破解密码**, 请须知

![public_pwd](https://github.com/gxr404/yuque-dl/assets/17134256/b546a9a3-68f0-4f76-b450-6b16f464db5d)

现有两种方式下载公开密码访问的知识库

#### 通过密码

```bash
yuque-dl "url" -p "知识库密码"

# 下载需要密码的单篇分享文档
yuque-dl doc "文档url" -p "文档密码"
```

#### 通过cookie

⚠️ 通过`cookie`公开密码访问的知识库两种情况:

- 已经登录语雀，访问需要密码的知识库 输入密码后使用`_yuque_session`这个cookie

    ```bash
    yuque-dl "url" -t "_yuque_session的值"
    ```

- 未登录语雀，访问需要密码的知识库 输入密码后需要使用`verified_books`/`verified_docs`这个cookie

    ```bash
    yuque-dl "url" -k "verified_books" -t "verified_books的值"
    ```

## 内置启动web服务可快速预览

使用[`vitepress`](https://vitepress.dev/)快速启动一个web服务提供可预览下载的内容

```bash
yuque-dl server ./download/知识库/

➜  Local:   http://localhost:5173/
➜  Network: use --host to expose
```

![server](https://github.com/gxr404/yuque-dl/assets/17134256/6d3a06cd-20b1-4eca-ae75-d9a90614336f)

## Feature

- [x] 支持下载中断继续
- [x] 支持图片下载本地
- [x] 支持下载分享私有的知识库
- [x] 支持转换表格类型的文档 (ps: 表格内插入图表暂不支持)
- [x] 添加toc目录功能
- [x] 添加测试
- [x] 添加附件下载
- [x] 支持下载单个或多个指定文档
- [x] 支持一键下载当前账号的所有知识库
- [x] 支持批量下载多个指定知识库
- [ ] 支持其他文档类型？🤔
- [ ] 直接打包成可执行文件 🤔

## 常见错误

1. 由于token可能含有 特殊字符导致参数识别错误

```bash
yuque-dl "https://www.yuque.com/yuque/thyzgp" -t "-a123"
yuque-dl [ERROR]: Unknown option `-1`
```

解决方案

```bash
yuque-dl "https://www.yuque.com/yuque/thyzgp" -t="-a123"
```

2. 附件下载失败，需设置登录token

附件文件下载需要用户登录token，即使是完全公开的知识库，下载附件也可能需要

完全公开的知识库未登录的情况下查看附件:

![attachments](https://github.com/user-attachments/assets/6e764abf-0da6-4fb8-ab96-7d027830b291)

3. 图片全部 403 / 提示「N 篇文档共 M 张图片未本地化」

语雀的图片转发签名 key 会轮换。轮换后旧版本签出的 sign 全部失效，表现为图片 403；
现在不再因此中断整篇，正文按远程链接保存并汇总提示，文档不会重复下载。

临时解决：用环境变量注入新 key，无需等新版本。

```bash
# Windows PowerShell
$env:YUQUE_IMAGE_SIGN_KEY = '新key'
# Linux / macOS
export YUQUE_IMAGE_SIGN_KEY='新key'
```

注意：降级文档会在 `progress.json` 里记下未本地化的图片张数（`imageFailed`）。修好 key 后加 `--incremental` 重跑，这些文档会自动补图，无需手工删 `progress.json`。

## 本地修复说明

除上面几条外，这个 fork 还调整了几处容易踩坑的行为：

- 附件、音视频文件名统一净化（去目录穿越、非法字符、Windows 保留名），并二次校验落盘路径不越出目标目录。
- 附件/音视频先写 `.part` 临时文件，成功后才改名；中途失败不会留下半截文件，下次重跑不会把残缺文件当成已下载。
- 音视频接口与正文接口都跟随知识库自身的 `host`，企业域/自定义域名下载不再打到 yuque.com。
- 图片 URL 拼进正则前先转义，签名 URL 里的 `?`、`&`、括号不会造成替换失效或整篇报错。
- 只用 `--ignore-img` + 忽略附件时不再额外请求正文 HTML；表格文档复用已有响应，单篇请求次数从 3 次降到 1–2 次。
- 用户知识库列表分页加上了上限，接口异常时不会无限翻页。
- 下载流更稳：命中登录页（需 token）时立即销毁响应流；下载过程中超过空闲超时（默认 60 秒无数据）会主动断开并清理 `.part`，不会让整个命令挂死。

## Tips

由于网络波动下载失败的，重新运行即可，已下载的进度不会受到影响
