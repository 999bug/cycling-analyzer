/**
 * AI 请求客户端（OpenAI 兼容 chat/completions，AI 接入 v2）。
 *
 * 浏览器直连服务商（BYOK 架构，无后端代理）：Key 只存本机浏览器，
 * 请求从用户浏览器直接发往服务商接口。个别服务商可能不开浏览器 CORS，
 * fetch 抛 TypeError 时给出指向「自定义兼容接口/中转站」的提示。
 *
 * v2 增强：
 * - 预设级附加请求头（Claude 官方 API 浏览器直连必须带
 *   anthropic-dangerous-direct-browser-access，经 AiRequestConfig.extraHeaders 合并）
 * - 「获取模型列表」：GET {baseUrl}/models，供设置页填充模型下拉
 * - 连接测试以 HTTP 200 为准（思考型模型可能把极小 max_tokens 全花在
 *   reasoning 上导致 content 为空，200 即代表 Key/地址/模型可用）
 * - OpenRouter 特有的「HTTP 200 + 错误体」透出真实原因
 *
 * 上行数据边界（硬约束）：调用方只能传聚合指标文案（见 aiPrompts），
 * 严禁把 GPS 轨迹点、逐点心率等原始序列塞进 prompt。
 */

/** 单次请求超时（毫秒）：文案生成是小请求，30 秒足够覆盖慢模型 */
import { hostOf, logAiDebug } from '@/features/ai/aiDebugLog'
import { logError } from '@/features/logging/errorLog'

const REQUEST_TIMEOUT_MS = 30_000

/**
 * 流式首字节超时（毫秒）：建连成功但服务端迟迟不吐第一个字节时终止。
 * 思考型模型也需在此窗口内给出首个 token，否则判定为连接假死
 * ——旧实现无任何总超时，服务端静默时 UI 会永久停在「正在生成」。
 */
const STREAM_FIRST_BYTE_TIMEOUT_MS = 15_000

/**
 * 流式排队等待上限（毫秒）：已收到服务端字节、但迟迟没有真实数据时终止。
 *
 * OpenRouter 等聚合平台在排队/过载期间会持续发 `: OPENROUTER PROCESSING`
 * 注释行——注释只证明连接活着，**不代表模型开始输出**。旧实现把「收到任意
 * 字节」当作活跃并不断重置闸门，于是注释行能把两道闸门无限顶掉：2026-09-22
 * 实测注释每 0.8 秒一条时请求 6 秒后仍 pending，界面永久停在「AI 解读中…」。
 */
const STREAM_QUEUE_TIMEOUT_MS = 60_000

/** 流式静默超时（毫秒）：已开始输出但长时间无新字节（连接假死） */
const STREAM_IDLE_TIMEOUT_MS = 20_000

/** 默认重试退避（毫秒）：最多重试两次，只对可重试错误生效 */
const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [500, 2_000]

/** 连接测试的最大输出 token（思考型模型会先产出 reasoning，需留余量） */
const TEST_MAX_TOKENS = 64

/** 连接测试的用户消息（要求极短回复，控制成本） */
const TEST_USER_MESSAGE = '请只回复两个字：正常'

/** AI 请求配置（来自 resolveAiConfig + 预设合并） */
export interface AiRequestConfig {
  /** OpenAI 兼容接口根地址（如 https://api.deepseek.com/v1） */
  baseUrl: string

  /** API Key */
  apiKey: string

  /** 模型 ID */
  model: string

  /** 厂商附加请求头（如 Claude 的浏览器直连专用头；可选） */
  extraHeaders?: Record<string, string>
}

/** 一次对话补全的参数 */
export interface ChatCompleteOptions {
  /** 系统提示（角色与硬性约束） */
  system: string

  /** 用户消息（数据 + 任务） */
  user: string

  /** 最大输出 token */
  maxTokens: number

  /** 采样温度（0~1；文案 0.7 / 解读 0.5） */
  temperature: number

  /** 超时毫秒数（缺省 REQUEST_TIMEOUT_MS） */
  timeoutMs?: number

  /**
   * 流式闸门覆盖（缺省走模块常量）：`first` 首字节（完全没字节）、
   * `queue` 排队（只收到 keep-alive 注释、没有真实数据）、`idle` 静默
   * （已开始输出后无新数据）。个别供应商建连与排队耗时差异大，允许调用方
   * 按需收紧或放宽；测试也据此跳过真实等待。
   */
  streamTimeoutsMs?: { first?: number; queue?: number; idle?: number }

  /**
   * 重试退避毫秒数组（缺省 [500, 2000]，即最多重试两次）。
   * 只对可重试错误生效（限流 / 5xx / 网络层 / 超时）；
   * 业务性失败（Key 无效、模型不存在、空内容等）一律不重试。
   * 注入 [0, 0] 可在测试中跳过等待。
   */
  retryDelaysMs?: readonly number[]

  /** 外部中断信号（可选，弹窗关闭等场景） */
  signal?: AbortSignal

  /**
   * 功能标签（可选，诊断日志用）：segment-name / share-caption /
   * insight-enhance …缺省记为 unknown。标签只进本机诊断日志，不参与请求。
   */
  featureTag?: string

  /**
   * 允许空正文（连接测试用）：思考型模型把 max_tokens 花在 reasoning 上时
   * content 可能为空，HTTP 200 依然代表 Key/地址/模型可用
   */
  emptyContentOk?: boolean
}

/** chat/completions 返回的 message 结构（只取需要的字段） */
interface ChatChoiceMessage {
  content?: string | null
  reasoning?: string | null
  reasoning_content?: string | null
}

/** chat/completions 响应体（只声明解析用到的字段） */
interface ChatCompletionResponse {
  choices?: Array<{ message?: ChatChoiceMessage; finish_reason?: string }>
  error?: { message?: string; code?: number | string }
}

/** OpenAI 兼容 /models 响应体 */
interface ModelsResponse {
  data?: Array<{ id?: string }>
  error?: { message?: string }
}

/** AI 请求失败（message 为可直接展示给用户的中文原因） */
export class AiRequestError extends Error {
  /**
   * @param message 用户可读的失败原因
   * @param cause 底层错误（日志排查用）
   */
  constructor(message: string, cause?: unknown) {
    super(message)
    this.name = 'AiRequestError'
    this.cause = cause
  }
}

/**
 * 可重试的 AI 请求失败：限流 / 5xx / 网络层失败 / 超时。
 * 与 AiRequestError 的唯一区别是重试策略——业务性失败（Key 无效、模型不存在、
 * 空内容）重试没有意义，故仍抛普通 AiRequestError。
 */
class AiRetryableError extends AiRequestError {}

/** HTTP 状态码是否值得重试：限流与服务端异常可自愈，4xx 业务错误重试无意义 */
function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500
}

/** 按可重试性构造请求错误，调用点只传布尔不必关心具体 class */
function requestError(message: string, retryable: boolean, cause?: unknown): AiRequestError {
  return retryable ? new AiRetryableError(message, cause) : new AiRequestError(message, cause)
}

/** 等待指定毫秒（重试退避用） */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 带退避的重试执行器。
 *
 * 只重试 AiRetryableError；业务性失败、外部已中断、重试次数用尽时直接抛出最后一次错误。
 *
 * @param task 单次执行体
 * @param delays 每次重试前的等待毫秒（长度即最大重试次数）
 * @param signal 外部中断信号（已中断则不再重试）
 */
async function runWithRetry<T>(
  task: () => Promise<T>,
  delays: readonly number[],
  signal?: AbortSignal,
): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      return await task()
    } catch (error) {
      lastError = error
      if (
        !(error instanceof AiRetryableError) ||
        attempt === delays.length ||
        signal?.aborted === true
      ) {
        break
      }
      await delay(delays[attempt])
    }
  }
  throw lastError
}

/**
 * 把 HTTP 状态码翻译成用户可读的原因。
 *
 * @param status HTTP 状态码
 * @param detail 服务商返回的错误详情（可能有）
 */
function statusMessage(status: number, detail: string): string {
  if (status === 401 || status === 403) {
    return 'Key 无效或没有该模型权限，请检查后重试'
  }
  if (status === 402) {
    return '账户余额不足，请到服务商控制台充值'
  }
  if (status === 404) {
    return '接口地址或模型名不存在：请确认地址以 /v1 结尾、模型名与服务商一致'
  }
  if (status === 429) {
    return '请求过于频繁或额度已用完，请稍后再试'
  }
  if (status >= 500) {
    return `服务商服务异常（${status}），请稍后再试${detail ? `：${detail}` : ''}`
  }
  return `请求失败（${status}）${detail ? `：${detail}` : ''}`
}

/**
 * 组装请求头（鉴权 + Content-Type + 厂商附加头）。
 *
 * @param config 请求配置
 */
function buildHeaders(config: AiRequestConfig): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
    ...config.extraHeaders,
  }
}

/**
 * 通用请求执行：超时与外部中断控制、网络层错误翻译。
 *
 * @param config 请求配置
 * @param url 完整请求地址
 * @param body 请求体（JSON 序列化前的对象）
 * @param signal 外部中断信号
 */
async function executeRequest(
  config: AiRequestConfig,
  url: string,
  body: unknown,
  signal?: AbortSignal,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onExternalAbort = () => controller.abort()
  signal?.addEventListener('abort', onExternalAbort)
  try {
    return await fetch(url, {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (error) {
    // fetch 的网络层失败统一翻译：CORS 拦截 / 断网 / 超时共用 TypeError。
    // 超时与网络错误都可由重试自愈（断网恢复 / 退避后限流解除），标为可重试；
    // 用户主动中断（外部 signal 已 aborted）不重试。
    if (controller.signal.aborted) {
      throw requestError('请求超时或已取消，请重试', signal?.aborted !== true, error)
    }
    throw requestError(
      '网络请求失败：可能是该服务商不允许浏览器直接调用（CORS），可改用「自定义」填写兼容接口或中转站地址',
      true,
      error,
    )
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
  }
}

/**
 * AI 调用失败留档（诊断日志 + 运行时错误日志，两处 catch 共用）。
 *
 * 全部字段脱敏：只记功能标签 / 模型 / 服务商域名与客户端已翻译的中文原因，
 * **不含 API Key、提示词与任何骑行数据**。
 *
 * 背景（2026-09-22）：失败此前只打 UI 内联提示，用户报障时导出错误日志
 * 里查不到任何 AI 线索，只能靠猜。
 *
 * @param config 请求配置
 * @param options 对话参数（取功能标签）
 * @param startedAt 发起时刻（算耗时）
 * @param error 失败原因
 */
function logAiFailure(
  config: AiRequestConfig,
  options: ChatCompleteOptions,
  startedAt: number,
  error: unknown,
): void {
  const feature = options.featureTag ?? 'unknown'
  const host = hostOf(config.baseUrl)
  logAiDebug({
    ts: startedAt,
    feature,
    model: config.model,
    host,
    status: 'error',
    durationMs: Date.now() - startedAt,
    detail: error instanceof AiRequestError ? error.message : String(error),
  })
  void logError('error', 'ai', error, { feature, model: config.model, host })
}

/**
 * 调用 OpenAI 兼容 chat/completions，返回模型输出文本。
 *
 * 外层为诊断日志包装（耗时 / 结果 / 失败原因，不含提示词内容），
 * 实际请求在 chatCompleteInternal。
 *
 * @param config 请求配置
 * @param options 对话参数
 * @returns 模型输出文本（已 trim）
 * @throws AiRequestError 用户可读的失败原因
 */
export async function chatComplete(
  config: AiRequestConfig,
  options: ChatCompleteOptions,
): Promise<string> {
  const startedAt = Date.now()
  try {
    const text = await chatCompleteInternal(config, options)
    logAiDebug({
      ts: startedAt,
      feature: options.featureTag ?? 'unknown',
      model: config.model,
      host: hostOf(config.baseUrl),
      status: 'ok',
      durationMs: Date.now() - startedAt,
      outputChars: text.length,
    })
    return text
  } catch (error) {
    logAiFailure(config, options, startedAt, error)
    throw error
  }
}

async function chatCompleteInternal(
  config: AiRequestConfig,
  options: ChatCompleteOptions,
): Promise<string> {
  return runWithRetry(
    () => chatCompleteOnce(config, options),
    options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS,
    options.signal,
  )
}

async function chatCompleteOnce(
  config: AiRequestConfig,
  options: ChatCompleteOptions,
): Promise<string> {
  const response = await executeRequest(
    config,
    `${config.baseUrl}/chat/completions`,
    {
      model: config.model,
      messages: [
        { role: 'system', content: options.system },
        { role: 'user', content: options.user },
      ],
      max_tokens: options.maxTokens,
      temperature: options.temperature,
      stream: false,
    },
    options.signal,
    options.timeoutMs,
  )

  let payload: ChatCompletionResponse
  if (!response.ok) {
    let detail = ''
    try {
      payload = (await response.json()) as ChatCompletionResponse
      detail = payload.error?.message ?? ''
    } catch {
      // 非 JSON 错误体：保留状态码提示即可
    }
    throw requestError(statusMessage(response.status, detail), isRetryableStatus(response.status))
  }

  payload = (await response.json()) as ChatCompletionResponse
  // OpenRouter 等厂商存在「HTTP 200 + 错误体」的情况，透出真实原因
  if (payload.error !== undefined) {
    throw new AiRequestError(`服务商返回错误：${payload.error.message ?? '未知原因'}`)
  }

  const content = payload.choices?.[0]?.message?.content?.trim() ?? ''
  if (content.length === 0) {
    if (options.emptyContentOk === true) {
      return ''
    }
    const reasoning =
      payload.choices?.[0]?.message?.reasoning ?? payload.choices?.[0]?.message?.reasoning_content
    if (reasoning !== null && reasoning !== undefined && reasoning.trim().length > 0) {
      throw new AiRequestError(
        '该模型把输出额度花在了思考过程上，正文为空：建议换非思考模型重试（或重试一次）',
      )
    }
    throw new AiRequestError('模型返回了空内容，请重试或换一个模型')
  }
  return content
}

/**
 * 连接测试：发一条极小请求验证 Key 与接口可用。
 * 以 HTTP 200 为准（不要求正文非空，思考型模型也能通过）。
 *
 * @param config 请求配置
 * @returns 往返延迟（毫秒）
 * @throws AiRequestError 用户可读的失败原因
 */
export async function testAiConnection(config: AiRequestConfig): Promise<number> {
  const startedAt = Date.now()
  await chatComplete(config, {
    system: '你是连通性测试端点，收到任何消息都只回复：正常',
    user: TEST_USER_MESSAGE,
    maxTokens: TEST_MAX_TOKENS,
    temperature: 0,
    emptyContentOk: true,
  })
  return Date.now() - startedAt
}

/**
 * 获取模型列表（OpenAI 兼容 GET /models），供设置页「获取模型列表」填充。
 *
 * @param config 请求配置（baseUrl + apiKey；extraHeaders 一并携带）
 * @returns 模型 id 列表（升序排序）
 * @throws AiRequestError 用户可读的失败原因
 */
export async function fetchAiModelList(config: AiRequestConfig): Promise<string[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    let response: Response
    try {
      response = await fetch(`${config.baseUrl}/models`, {
        method: 'GET',
        headers: buildHeaders(config),
        signal: controller.signal,
      })
    } catch (error) {
      if (controller.signal.aborted) {
        throw new AiRequestError('请求超时或已取消，请重试', error)
      }
      throw new AiRequestError(
        '网络请求失败：可能是该服务商不允许浏览器直接调用（CORS），可改手填模型名',
        error,
      )
    }
    if (!response.ok) {
      let detail = ''
      try {
        const payload = (await response.json()) as ModelsResponse
        detail = payload.error?.message ?? ''
      } catch {
        // 非 JSON 错误体：保留状态码提示即可
      }
      throw new AiRequestError(statusMessage(response.status, detail))
    }
    const payload = (await response.json()) as ModelsResponse
    const ids = (payload.data ?? [])
      .map((item) => item.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
    if (ids.length === 0) {
      throw new AiRequestError('服务商未返回模型列表，请手填模型名')
    }
    return ids.sort((a, b) => a.localeCompare(b))
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 流式对话补全（SSE，agent 式生成专用，AI 接入 v3）。
 *
 * 与 chatComplete 的区别：
 * - `stream: true`，思考（reasoning）与正文（content）delta 逐段经回调吐出，
 *   供 UI 实时展示思考过程（v3 交互核心）
 * - **无总时长上限**（思考型模型输出 30 秒以上是常态），但有三道闸门：
 *   首字节（15s，完全没字节）、排队（60s，只收到 keep-alive 注释、模型迟迟
 *   没开始输出）、静默（20s，已开始输出但长时间无新数据）。闸门按**绝对截止
 *   时刻**判定，且**只有真实 data: 行才续期**——注释行只证明连接活着，不再把
 *   闸门无限顶掉（2026-09-22 实测：旧实现下 OpenRouter 排队注释每 0.8s 一条，
 *   请求永不失败）。超时若已产出正文则按「保留部分」返回，只收到思考过程或
 *   什么都没有才算失败并允许重试
 * - **空正文一律按失败抛出**（与非流式 chatCompleteOnce 同口径），不再静默
 *   返回空串——否则上层进 done 态且不写缓存，界面永久停在「正在生成…」
 * - 外部中断（用户点「终止」）**不抛错**，返回已收到的部分内容——
 *   已产生部分保留进编辑框、按实际用量计费（v3 原型定稿行为）
 * - 只在尚未产出任何内容时才重试（已回调 delta 再重发会重复拼接正文且重复计费）
 *
 * @param config 请求配置（extraHeaders 照常合并）
 * @param options 对话参数（timeoutMs 对流式的总时长无效，空闲闸门另计）
 * @param handlers delta 回调（可选）
 * @returns 全量 content 与 reasoning（用户中断时为已收到部分）
 * @throws AiRequestError 用户可读的失败原因
 */
export async function streamChatComplete(
  config: AiRequestConfig,
  options: ChatCompleteOptions,
  handlers: AgentStreamHandlers = {},
): Promise<AgentStreamResult> {
  const startedAt = Date.now()
  try {
    const result = await streamChatCompleteInternal(config, options, handlers)
    logAiDebug({
      ts: startedAt,
      feature: options.featureTag ?? 'unknown',
      model: config.model,
      host: hostOf(config.baseUrl),
      status: 'ok',
      durationMs: Date.now() - startedAt,
      outputChars: result.content.length,
    })
    return result
  } catch (error) {
    logAiFailure(config, options, startedAt, error)
    throw error
  }
}

async function streamChatCompleteInternal(
  config: AiRequestConfig,
  options: ChatCompleteOptions,
  handlers: AgentStreamHandlers,
): Promise<AgentStreamResult> {
  // 流式只在「尚未产出任何内容」时才允许重试：一旦回调过 delta，用户已看到部分输出，
  // 重发会重复拼接正文（且重复计费），故 attemptStream 产出后抛出的都是不可重试错误
  return runWithRetry(
    () => attemptStream(config, options, handlers),
    options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS,
    options.signal,
  )
}

/** 单次流式尝试：首字节超时与静默超时任一触发即中断读取，不再无限等待 */
async function attemptStream(
  config: AiRequestConfig,
  options: ChatCompleteOptions,
  handlers: AgentStreamHandlers,
): Promise<AgentStreamResult> {
  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onExternalAbort)

  let response: Response
  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: 'system', content: options.system },
          { role: 'user', content: options.user },
        ],
        max_tokens: options.maxTokens,
        temperature: options.temperature,
        stream: true,
      }),
      signal: controller.signal,
    })
  } catch (error) {
    options.signal?.removeEventListener('abort', onExternalAbort)
    if (controller.signal.aborted) {
      return { content: '', reasoning: '' }
    }
    throw requestError(
      '网络请求失败：可能是该服务商不允许浏览器直接调用（CORS），可改用「自定义」填写兼容接口或中转站地址',
      true,
      error,
    )
  }

  // 无响应体：无法走流式读取，整体按普通 JSON 解析（厂商忽略 stream 参数的兜底）
  if (response.body === null || response.body === undefined) {
    options.signal?.removeEventListener('abort', onExternalAbort)
    if (controller.signal.aborted) {
      return { content: '', reasoning: '' }
    }
    if (!response.ok) {
      let detail = ''
      try {
        const payload = (await response.json()) as ChatCompletionResponse
        detail = payload.error?.message ?? ''
      } catch {
        // 非 JSON 错误体：保留状态码提示即可
      }
      throw requestError(statusMessage(response.status, detail), isRetryableStatus(response.status))
    }
    const payload = (await response.json()) as ChatCompletionResponse
    if (payload.error !== undefined) {
      throw new AiRequestError(`服务商返回错误：${payload.error.message ?? '未知原因'}`)
    }
    const message = payload.choices?.[0]?.message
    const fullContent = message?.content?.trim() ?? ''
    const fullReasoning = message?.reasoning ?? message?.reasoning_content ?? ''
    if (fullReasoning.length > 0) {
      handlers.onReasoning?.(fullReasoning)
    }
    if (fullContent.length > 0) {
      handlers.onContent?.(fullContent)
    }
    // 无响应体兜底路径同样不允许空正文静默成功（口径见 emptyContentError）
    if (options.emptyContentOk !== true && fullContent.length === 0) {
      throw emptyContentError(fullReasoning)
    }
    return { content: fullContent, reasoning: fullReasoning }
  }

  // HTTP 错误响应但带响应体（限流 / 5xx 的错误体）：按状态码直接抛出，不走流式解析
  if (!response.ok) {
    options.signal?.removeEventListener('abort', onExternalAbort)
    let detail = ''
    try {
      const payload = (await response.json()) as ChatCompletionResponse
      detail = payload.error?.message ?? ''
    } catch {
      // 非 JSON 错误体：保留状态码提示即可
    }
    throw requestError(statusMessage(response.status, detail), isRetryableStatus(response.status))
  }

  let content = ''
  let reasoning = ''
  let sawData = false
  let sawDone = false
  let sawNonSse = false
  // 全量原始响应（非 SSE 兜底解析用；SSE 分行只从行缓冲取，避免碎片错位）
  let rawAll = ''
  let lineBuf = ''
  /** 空闲超时已触发（首字节 / 排队 / 静默），用于区分「超时」与「用户主动中断」 */
  let timedOut = false
  /** 收到过任意字节（含 SSE 注释 / keep-alive）：连接活着，但不代表模型在输出 */
  let sawServerByte = false
  /**
   * 闸门截止时刻（绝对时间）。三道口径：完全没字节按首字节、只有注释按排队、
   * 有真实数据后按静默续期。用绝对时刻而不是「每次 read 重新计时」——
   * 否则 keep-alive 注释每来一条就把闸门往后推一次，永远等不到超时。
   */
  let deadlineMs =
    Date.now() + (options.streamTimeoutsMs?.first ?? STREAM_FIRST_BYTE_TIMEOUT_MS)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()

  /**
   * 读一段流并带闸门超时。
   *
   * 超时用独立的 timer 与 read() 竞速实现，**不**依赖 reader 响应 abort：
   * 自定义 reader 桩可能不响应 abort 信号，只等 read() 自行 resolve 会让超时形同虚设。
   *
   * @param waitMs 本次允许的最长等待（距闸门截止时刻的剩余毫秒，由调用方算好）
   */
  const readChunk = (waitMs: number): Promise<{ done: boolean; value?: Uint8Array } | 'timeout'> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
        resolve('timeout')
      }, waitMs)
      reader.read().then(
        (result) => {
          clearTimeout(timer)
          resolve(result as { done: boolean; value?: Uint8Array })
        },
        (error) => {
          clearTimeout(timer)
          // 超时触发的 abort 会让 read 失败，此时按超时处理而不是抛错
          if (timedOut) {
            resolve('timeout')
            return
          }
          reject(error)
        },
      )
    })

  /** 处理一条 data: 事件；返回是否收到 [DONE] */
  const handleDataEvent = (data: string): boolean => {
    if (data === '[DONE]') {
      return true
    }
    let payload: StreamChunk
    try {
      payload = JSON.parse(data) as StreamChunk
    } catch {
      return false
    }
    if (payload.error !== undefined) {
      throw new AiRequestError(`服务商返回错误：${payload.error.message ?? '未知原因'}`)
    }
    const delta = payload.choices?.[0]?.delta
    if (delta === undefined) {
      return false
    }
    const reasoningDelta = delta.reasoning ?? delta.reasoning_content
    if (typeof reasoningDelta === 'string' && reasoningDelta.length > 0) {
      reasoning += reasoningDelta
      handlers.onReasoning?.(reasoningDelta)
    }
    if (typeof delta.content === 'string' && delta.content.length > 0) {
      content += delta.content
      handlers.onContent?.(delta.content)
    }
    return false
  }

  try {
    while (true) {
      const waitMs = deadlineMs - Date.now()
      if (waitMs <= 0) {
        // 截止时刻已过（上一批字节把窗口耗光）：与 read 竞速超时同语义
        timedOut = true
        controller.abort()
        break
      }
      const chunk = await readChunk(waitMs)
      if (chunk === 'timeout' || chunk.done) {
        break
      }
      const text = decoder.decode(chunk.value, { stream: true })
      if (!sawServerByte) {
        // 首个字节（哪怕只是注释行）：连接确认活着，闸门切到排队口径；
        // 之后注释不再续期，只证明「还连着」不证明「模型在输出」
        sawServerByte = true
        deadlineMs = Date.now() + (options.streamTimeoutsMs?.queue ?? STREAM_QUEUE_TIMEOUT_MS)
      }
      // 全量原始响应只在「非 SSE 兜底」场景用得到，确认是 SSE 后停止累积，
      // 避免长输出时字符串线性占内存
      if (!sawData) {
        rawAll += text
      }
      lineBuf += text
      /** 本批是否含真实 data: 行（决定闸门是否按静默口径续期） */
      let sawDataLine = false
      // 按 \n 切完整行（半行留缓冲），逐行处理 SSE 事件
      let newlineIndex = lineBuf.indexOf('\n')
      while (newlineIndex !== -1) {
        const line = lineBuf.slice(0, newlineIndex).trim()
        lineBuf = lineBuf.slice(newlineIndex + 1)
        if (line.length === 0 || line.startsWith(':')) {
          // 空行 / SSE 注释（如 OpenRouter 的 : OPENROUTER PROCESSING）
          newlineIndex = lineBuf.indexOf('\n')
          continue
        }
        if (!line.startsWith('data:')) {
          // 非 SSE 内容：整体标记为普通 JSON 兜底，继续收完再解析
          sawNonSse = true
          newlineIndex = lineBuf.indexOf('\n')
          continue
        }
        sawData = true
        sawDataLine = true
        if (handleDataEvent(line.slice(5).trim())) {
          sawDone = true
          break
        }
        newlineIndex = lineBuf.indexOf('\n')
      }
      if (sawDataLine) {
        // 模型确实在吐数据：闸门按静默口径重新计时
        deadlineMs = Date.now() + (options.streamTimeoutsMs?.idle ?? STREAM_IDLE_TIMEOUT_MS)
      }
      if (sawDone || sawNonSse || controller.signal.aborted) {
        break
      }
    }

    // 超时：已产出正文则保留已收到部分（与用户主动中断同语义，不丢已生成内容、
    // 也不重复计费）；一个正文都没有才算失败，并按「卡在哪一段」给出可分辨的
    // 原因与重试策略
    if (timedOut) {
      if (content.length > 0) {
        return { content, reasoning }
      }
      // 只收到思考过程：重试有机会补上正文
      if (reasoning.length > 0) {
        throw requestError('只收到思考过程、未收到正文，请重试或换一个模型', true)
      }
      // 有真实数据但停住了：连接假死，重试可自愈
      if (sawData) {
        throw requestError('长时间没有收到新内容，连接可能已中断，请重试', true)
      }
      // 只收到 keep-alive 注释：服务商在排队/过载。**不重试**——立刻重发只会
      // 重新排队，白白让用户多等两倍时间，不如直接给出可操作的提示
      if (sawServerByte) {
        throw requestError(
          '服务商迟迟没有开始输出（排队或过载），请稍后重试或换一个模型',
          false,
        )
      }
      throw requestError('服务商迟迟没有响应，请重试', true)
    }

    // 非 SSE 响应体兜底（个别厂商忽略 stream 参数返回普通 JSON）：整体解析并一次性回调
    if (!sawData) {
      let payload: ChatCompletionResponse
      try {
        payload = JSON.parse(rawAll.trim()) as ChatCompletionResponse
      } catch (error) {
        throw new AiRequestError('服务商未返回流式数据，请重试或检查接口地址', error)
      }
      if (payload.error !== undefined) {
        throw new AiRequestError(`服务商返回错误：${payload.error.message ?? '未知原因'}`)
      }
      const message = payload.choices?.[0]?.message
      const fullContent = message?.content?.trim() ?? ''
      const fullReasoning = message?.reasoning ?? message?.reasoning_content ?? ''
      if (fullReasoning.length > 0) {
        reasoning += fullReasoning
        handlers.onReasoning?.(fullReasoning)
      }
      if (fullContent.length > 0) {
        content += fullContent
        handlers.onContent?.(fullContent)
      }
    }
  } catch (error) {
    // 超时是本函数主动抛出的失败，不能被下面「已中断则静默返回部分内容」的逻辑吞掉
    if (timedOut) {
      throw error
    }
    if (!controller.signal.aborted) {
      throw new AiRequestError(
        error instanceof AiRequestError ? error.message : '流式读取中断，请重试',
        error,
      )
    }
  } finally {
    reader.releaseLock()
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
  // 空正文不能当成功返回：上层（useAgentStream）会进 done 态、界面停在
  // 「正在生成…」且不写缓存，用户看到的是「点了没反应」——2026-09-22 实测
  // OpenRouter 免费档返回 finish_reason=length 且无正文时即命中此路径。
  // 用户主动中断（已 aborted）不在此列：那是「已终止」语义。
  if (
    options.emptyContentOk !== true &&
    content.trim().length === 0 &&
    !controller.signal.aborted
  ) {
    throw emptyContentError(reasoning)
  }
  return { content, reasoning }
}

/**
 * 空正文的失败原因（与 chatCompleteOnce 口径一致）：有思考无正文时给出
 * 「换非思考模型」的可执行建议，否则只报空内容。
 *
 * @param reasoning 已收到的思考文本
 */
function emptyContentError(reasoning: string): AiRequestError {
  if (reasoning.trim().length > 0) {
    return new AiRequestError(
      '该模型把输出额度花在了思考过程上，正文为空：建议换非思考模型重试（或重试一次）',
    )
  }
  return new AiRequestError('模型返回了空内容，请重试或换一个模型')
}

/** 流式 delta 事件体（只声明解析用到的字段） */
interface StreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null
      reasoning?: string | null
      reasoning_content?: string | null
    }
  }>
  error?: { message?: string }
}

/** 流式回调集合 */
export interface AgentStreamHandlers {
  /** 思考过程 delta（逐段） */
  onReasoning?(delta: string): void

  /** 正文 delta（逐段） */
  onContent?(delta: string): void
}

/** 流式结果（正常完成或用户中断的已收部分） */
export interface AgentStreamResult {
  content: string
  reasoning: string
}
