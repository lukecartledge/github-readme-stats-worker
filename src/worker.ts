import { renderRepoCard } from './cards/repo.js'
import { renderStatsCard } from './cards/stats.js'
import { renderStreakCard } from './cards/streak.js'
import { renderTopLanguages } from './cards/top-languages.js'
import { guardAccess } from './common/access.js'
import {
  CACHE_TTL,
  DURATIONS,
  resolveCacheSeconds,
  setCacheHeaders,
  setErrorCacheHeaders,
} from './common/cache.js'
import { MissingParamError, retrieveSecondaryMessage } from './common/error.js'
import { parseArray, parseBoolean } from './common/ops.js'
import { renderError } from './common/render.js'
import { fetchRepo } from './fetchers/repo.js'
import { fetchStats } from './fetchers/stats.js'
import { fetchStreak } from './fetchers/streak.js'
import { fetchTopLanguages } from './fetchers/top-languages.js'
import { isLocaleAvailable } from './translations.js'

interface Env {
  GH_PAT_1?: string
  GH_PAT_2?: string
  GH_PAT_3?: string
  GH_PAT_4?: string
  CACHE_MAX_AGE?: string
  WHITELIST?: string
  GIST_WHITELIST?: string
  EXCLUDE_REPO?: string
  FETCH_MULTI_PAGE_STARS?: string
  NODE_ENV?: string
  ANALYTICS?: AnalyticsEngineDataset
  SVG_CACHE?: KVNamespace
  [key: string]: unknown
}

const SVG_CONTENT_TYPE = 'image/svg+xml'

const getResponse = (svg: string, cacheHeaders: Record<string, string>, status = 200): Response => {
  const headers = new Headers({
    'Content-Type': SVG_CONTENT_TYPE,
    ...cacheHeaders,
  })
  return new Response(svg, { status, headers })
}

const getBaseColorOptions = (params: Record<string, string | undefined>): Record<string, string | undefined> => ({
  title_color: params.title_color,
  text_color: params.text_color,
  bg_color: params.bg_color,
  border_color: params.border_color,
  theme: params.theme,
})

const STATS_CARD_CACHE = CACHE_TTL.STATS_CARD as { DEFAULT: number; MIN: number; MAX: number }
const STREAK_CARD_CACHE = CACHE_TTL.STREAK_CARD as { DEFAULT: number; MIN: number; MAX: number }
const TOP_LANGS_CARD_CACHE = CACHE_TTL.TOP_LANGS_CARD as { DEFAULT: number; MIN: number; MAX: number }
const PIN_CARD_CACHE = CACHE_TTL.PIN_CARD as { DEFAULT: number; MIN: number; MAX: number }

const handleStatsRoute = async (url: URL, env: Env): Promise<Response> => {
  const params = Object.fromEntries(url.searchParams.entries())
  const colors = getBaseColorOptions(params)

  const access = guardAccess({
    res: { send: (value: string) => value },
    id: params.username,
    type: 'username',
    env,
    colors,
  })

  if (!access.isPassed) {
    return getResponse(String(access.result ?? ''), setErrorCacheHeaders(), 200)
  }

  if (params.locale && !isLocaleAvailable(params.locale)) {
    return getResponse(
      renderError({
        message: 'Something went wrong',
        secondaryMessage: 'Language not found',
        renderOptions: colors,
      }),
      setErrorCacheHeaders(),
      200,
    )
  }

  try {
    const showStats = parseArray(params.show)
    const stats = await fetchStats(
      params.username,
      parseBoolean(params.include_all_commits),
      parseArray(params.exclude_repo),
      showStats.includes('prs_merged') || showStats.includes('prs_merged_percentage'),
      showStats.includes('discussions_started'),
      showStats.includes('discussions_answered'),
      parseInt(params.commits_year, 10),
      env,
    )

    const cacheSeconds = resolveCacheSeconds({
      requested: parseInt(params.cache_seconds, 10),
      def: STATS_CARD_CACHE.DEFAULT,
      min: STATS_CARD_CACHE.MIN,
      max: STATS_CARD_CACHE.MAX,
    })

    const svg = renderStatsCard(stats, {
      hide: parseArray(params.hide),
      show_icons: parseBoolean(params.show_icons),
      hide_title: parseBoolean(params.hide_title),
      hide_border: parseBoolean(params.hide_border),
      card_width: parseInt(params.card_width, 10),
      hide_rank: parseBoolean(params.hide_rank),
      include_all_commits: parseBoolean(params.include_all_commits),
      commits_year: parseInt(params.commits_year, 10),
      line_height: params.line_height,
      title_color: params.title_color,
      ring_color: params.ring_color,
      icon_color: params.icon_color,
      text_color: params.text_color,
      text_bold: parseBoolean(params.text_bold),
      bg_color: params.bg_color,
      theme: params.theme,
      custom_title: params.custom_title,
      border_radius: params.border_radius,
      border_color: params.border_color,
      number_format: params.number_format,
      number_precision: parseInt(params.number_precision, 10),
      locale: params.locale ? params.locale.toLowerCase() : null,
      disable_animations: parseBoolean(params.disable_animations),
      rank_icon: params.rank_icon,
      show: showStats,
    })

    return getResponse(svg, setCacheHeaders(cacheSeconds), 200)
  } catch (err) {
    const isError = err instanceof Error
    const message = isError ? err.message : 'An unknown error occurred'
    const secondaryMessage = isError ? retrieveSecondaryMessage(err) : undefined

    return getResponse(
      renderError({
        message,
        secondaryMessage,
        renderOptions: {
          ...colors,
          show_repo_link: !(err instanceof MissingParamError),
        },
      }),
      setErrorCacheHeaders(),
      200,
    )
  }
}

const handleTopLanguagesRoute = async (url: URL, env: Env): Promise<Response> => {
  const params = Object.fromEntries(url.searchParams.entries())
  const colors = getBaseColorOptions(params)

  const access = guardAccess({
    res: { send: (value: string) => value },
    id: params.username,
    type: 'username',
    env,
    colors,
  })

  if (!access.isPassed) {
    return getResponse(String(access.result ?? ''), setErrorCacheHeaders(), 200)
  }

  if (params.locale && !isLocaleAvailable(params.locale)) {
    return getResponse(
      renderError({
        message: 'Something went wrong',
        secondaryMessage: 'Locale not found',
        renderOptions: colors,
      }),
      setErrorCacheHeaders(),
      200,
    )
  }

  if (
    params.layout !== undefined &&
    (typeof params.layout !== 'string' ||
      !['compact', 'normal', 'donut', 'donut-vertical', 'pie'].includes(params.layout))
  ) {
    return getResponse(
      renderError({
        message: 'Something went wrong',
        secondaryMessage: 'Incorrect layout input',
        renderOptions: colors,
      }),
      setErrorCacheHeaders(),
      200,
    )
  }

  if (
    params.stats_format !== undefined &&
    (typeof params.stats_format !== 'string' ||
      !['bytes', 'percentages'].includes(params.stats_format))
  ) {
    return getResponse(
      renderError({
        message: 'Something went wrong',
        secondaryMessage: 'Incorrect stats_format input',
        renderOptions: colors,
      }),
      setErrorCacheHeaders(),
      200,
    )
  }

  try {
    const topLangs = await fetchTopLanguages(
      params.username,
      parseArray(params.exclude_repo),
      params.size_weight,
      params.count_weight,
      env,
    )

    const cacheSeconds = resolveCacheSeconds({
      requested: parseInt(params.cache_seconds, 10),
      def: TOP_LANGS_CARD_CACHE.DEFAULT,
      min: TOP_LANGS_CARD_CACHE.MIN,
      max: TOP_LANGS_CARD_CACHE.MAX,
    })

    const svg = renderTopLanguages(topLangs, {
      custom_title: params.custom_title,
      hide_title: parseBoolean(params.hide_title),
      hide_border: parseBoolean(params.hide_border),
      card_width: parseInt(params.card_width, 10),
      hide: parseArray(params.hide),
      title_color: params.title_color,
      text_color: params.text_color,
      bg_color: params.bg_color,
      theme: params.theme,
      layout: params.layout as 'compact' | 'normal' | 'donut' | 'donut-vertical' | 'pie' | undefined,
      langs_count: parseInt(params.langs_count, 10) || undefined,
      border_radius: params.border_radius,
      border_color: params.border_color,
      locale: params.locale ? params.locale.toLowerCase() : null,
      disable_animations: parseBoolean(params.disable_animations),
      hide_progress: parseBoolean(params.hide_progress),
      stats_format: params.stats_format as 'bytes' | 'percentages' | undefined,
    })

    return getResponse(svg, setCacheHeaders(cacheSeconds), 200)
  } catch (err) {
    const isError = err instanceof Error
    const message = isError ? err.message : 'An unknown error occurred'
    const secondaryMessage = isError ? retrieveSecondaryMessage(err) : undefined

    return getResponse(
      renderError({
        message,
        secondaryMessage,
        renderOptions: {
          ...colors,
          show_repo_link: !(err instanceof MissingParamError),
        },
      }),
      setErrorCacheHeaders(),
      200,
    )
  }
}

const handlePinRoute = async (url: URL, env: Env): Promise<Response> => {
  const params = Object.fromEntries(url.searchParams.entries())
  const colors = getBaseColorOptions(params)

  const access = guardAccess({
    res: { send: (value: string) => value },
    id: params.username,
    type: 'username',
    env,
    colors,
  })

  if (!access.isPassed) {
    return getResponse(String(access.result ?? ''), setErrorCacheHeaders(), 200)
  }

  if (params.locale && !isLocaleAvailable(params.locale)) {
    return getResponse(
      renderError({
        message: 'Something went wrong',
        secondaryMessage: 'Locale not found',
        renderOptions: colors,
      }),
      setErrorCacheHeaders(),
      200,
    )
  }

  try {
    const repoData = await fetchRepo(params.username, params.repo, env)

    const cacheSeconds = resolveCacheSeconds({
      requested: parseInt(params.cache_seconds, 10),
      def: PIN_CARD_CACHE.DEFAULT,
      min: PIN_CARD_CACHE.MIN,
      max: PIN_CARD_CACHE.MAX,
    })

    const svg = renderRepoCard(repoData, {
      hide_border: parseBoolean(params.hide_border),
      title_color: params.title_color,
      icon_color: params.icon_color,
      text_color: params.text_color,
      bg_color: params.bg_color,
      theme: params.theme,
      border_radius: params.border_radius,
      border_color: params.border_color,
      show_owner: parseBoolean(params.show_owner),
      locale: params.locale ? params.locale.toLowerCase() : null,
      description_lines_count: parseInt(params.description_lines_count, 10),
    })

    return getResponse(svg, setCacheHeaders(cacheSeconds), 200)
  } catch (err) {
    const isError = err instanceof Error
    const message = isError ? err.message : 'An unknown error occurred'
    const secondaryMessage = isError ? retrieveSecondaryMessage(err) : undefined

    return getResponse(
      renderError({
        message,
        secondaryMessage,
        renderOptions: {
          ...colors,
          show_repo_link: !(err instanceof MissingParamError),
        },
      }),
      setErrorCacheHeaders(),
      200,
    )
  }
}

const handleStreakRoute = async (url: URL, env: Env): Promise<Response> => {
  const params = Object.fromEntries(url.searchParams.entries())
  const colors = getBaseColorOptions(params)

  const access = guardAccess({
    res: { send: (value: string) => value },
    id: params.username,
    type: 'username',
    env,
    colors,
  })

  if (!access.isPassed) {
    return getResponse(String(access.result ?? ''), setErrorCacheHeaders(), 200)
  }

  if (params.locale && !isLocaleAvailable(params.locale)) {
    return getResponse(
      renderError({
        message: 'Something went wrong',
        secondaryMessage: 'Locale not found',
        renderOptions: colors,
      }),
      setErrorCacheHeaders(),
      200,
    )
  }

  try {
    const streakData = await fetchStreak(params.username, env)

    const cacheSeconds = resolveCacheSeconds({
      requested: parseInt(params.cache_seconds, 10),
      def: STREAK_CARD_CACHE.DEFAULT,
      min: STREAK_CARD_CACHE.MIN,
      max: STREAK_CARD_CACHE.MAX,
    })

    const svg = renderStreakCard(streakData, {
      hide_border: parseBoolean(params.hide_border),
      title_color: params.title_color,
      text_color: params.text_color,
      bg_color: params.bg_color,
      border_color: params.border_color,
      theme: params.theme,
      border_radius: params.border_radius,
      locale: params.locale ? params.locale.toLowerCase() : null,
      disable_animations: parseBoolean(params.disable_animations),
    })

    return getResponse(svg, setCacheHeaders(cacheSeconds), 200)
  } catch (err) {
    const isError = err instanceof Error
    const message = isError ? err.message : 'An unknown error occurred'
    const secondaryMessage = isError ? retrieveSecondaryMessage(err) : undefined

    return getResponse(
      renderError({
        message,
        secondaryMessage,
        renderOptions: {
          ...colors,
          show_repo_link: !(err instanceof MissingParamError),
        },
      }),
      setErrorCacheHeaders(),
      200,
    )
  }
}

const buildCacheKey = (url: URL): Request => {
  const normalized = new URL(url.toString())
  normalized.pathname = normalized.pathname.replace(/\/+$/, '') || '/'
  normalized.searchParams.sort()
  return new Request(normalized.toString())
}

const buildKvKey = (url: URL): string => {
  const normalized = new URL(url.toString())
  normalized.pathname = normalized.pathname.replace(/\/+$/, '') || '/'
  normalized.searchParams.sort()
  return normalized.pathname + normalized.search
}

const CACHED_ROUTES = new Set(['/api', '/api/top-langs', '/api/pin', '/api/streak'])

interface AnalyticsParams {
  route: string
  username: string | undefined
  theme: string | undefined
  cacheStatus: string | null
  responseTime: number
}

const writeAnalytics = (env: Env, { route, username, theme, cacheStatus, responseTime }: AnalyticsParams): void => {
  if (!env.ANALYTICS) return
  env.ANALYTICS.writeDataPoint({
    blobs: [route, username || '', theme || 'default', cacheStatus ?? ''],
    doubles: [responseTime],
    indexes: [route],
  })
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const startTime = Date.now()
    const url = new URL(request.url)
    const pathname = url.pathname.replace(/\/+$/, '') || '/'

    if (pathname === '/health') {
      return new Response(JSON.stringify({ status: 'ok', timestamp: Date.now() }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (!CACHED_ROUTES.has(pathname)) {
      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }

    const params = Object.fromEntries(url.searchParams.entries())
    const cache = (caches as unknown as { default: Cache }).default
    const cacheKey = buildCacheKey(url)

    const cached = await cache.match(cacheKey)
    if (cached) {
      const response = new Response(cached.body, cached)
      response.headers.set('X-Cache', 'HIT')
      writeAnalytics(env, {
        route: pathname,
        username: params.username,
        theme: params.theme,
        cacheStatus: 'HIT',
        responseTime: Date.now() - startTime,
      })
      return response
    }

    let response: Response | undefined
    if (pathname === '/api') {
      response = await handleStatsRoute(url, env)
    } else if (pathname === '/api/top-langs') {
      response = await handleTopLanguagesRoute(url, env)
    } else if (pathname === '/api/pin') {
      response = await handlePinRoute(url, env)
    } else if (pathname === '/api/streak') {
      response = await handleStreakRoute(url, env)
    }

    if (!response) {
      return new Response('Not Found', { status: 404 })
    }

    const isError = response.headers.get('X-Card-Error') === '1'
    const kvKey = buildKvKey(url)

    if (!isError) {
      response.headers.set('X-Cache', 'MISS')
      const svgBody = await response.clone().text()
      ctx.waitUntil(
        Promise.all([
          cache.put(cacheKey, response.clone()),
          env.SVG_CACHE
            ? env.SVG_CACHE.put(kvKey, svgBody, { expirationTtl: 30 * 24 * 60 * 60 })
            : Promise.resolve(),
        ]),
      )
    } else if (env.SVG_CACHE) {
      const stale = await env.SVG_CACHE.get(kvKey)
      if (stale) {
        response = getResponse(stale, setCacheHeaders(DURATIONS.TWO_HOURS), 200)
        response.headers.set('X-Cache', 'STALE')
        ctx.waitUntil(cache.put(cacheKey, response.clone()))
      } else {
        response.headers.set('X-Cache', 'MISS')
        ctx.waitUntil(cache.put(cacheKey, response.clone()))
      }
    } else {
      response.headers.set('X-Cache', 'MISS')
      ctx.waitUntil(cache.put(cacheKey, response.clone()))
    }

    writeAnalytics(env, {
      route: pathname,
      username: params.username,
      theme: params.theme,
      cacheStatus: response.headers.get('X-Cache'),
      responseTime: Date.now() - startTime,
    })

    return response
  },
} satisfies ExportedHandler<Env>
