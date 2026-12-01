//#region constants
import {
    type CommentReply,
    type CommentResponse,
    ContentTypeOptions,
    DateOptions,
    DurationOptions,
    type FilterGroups,
    type FilterOptions,
    type Filters,
    type OtherFilters,
    type SauceplusChannelSearchType,
    type SauceplusSearchType,
    type ContentProgress,
    type ContentSearchDocument,
    type ContentSearchResponse,
    type CreatorInfoResponse,
    type CreatorStatus,
    type CreatorVideosResponse,
    type Delivery,
    type DeliveryVariant,
    type SauceplusSource,
    type ParentImage,
    type Post,
    type SubscriptionResponse,
    type VideoAttachment,
    type MediaType,
    type Settings,
    type State,
    StreamFormat,
    type PostWithLivestream,
    type PostResult
} from "./types.js"

const PLATFORM = "Sauceplus"
const DEFAULT_USER_AGENT = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36"

const PLATFORM_URL = "https://www.sauceplus.com"
const BASE_API_URL = "https://www.sauceplus.com/api"
const SUBSCRIPTIONS_URL = `${BASE_API_URL}/v3/user/subscriptions` as const
const POST_URL = `${BASE_API_URL}/v3/content/post` as const
const DELIVERY_URL = `${BASE_API_URL}/v3/delivery/info` as const
const LIST_URL = `${BASE_API_URL}/v3/content/creator/list` as const
const COMMENTS_URL = `${BASE_API_URL}/v3/comment` as const
const COMMENT_REPLIES_URL = `${BASE_API_URL}/v3/comment/replies` as const
const CREATOR_NAMED_URL = `${BASE_API_URL}/v3/creator/named` as const
const CREATOR_INFO_URL = `${BASE_API_URL}/v3/creator/info` as const
const RELATED_URL = `${BASE_API_URL}/v3/content/related` as const
const PROGRESS_URL = `${BASE_API_URL}/v3/content/progress` as const
const CREATOR_SEARCH_URL = `${BASE_API_URL}/v3/creator/list` as const
const CREATOR_CONTENT_URL = `${BASE_API_URL}/v3/content/creator` as const
const CONTENT_SEARCH_URL = `${BASE_API_URL}/v3/content/search` as const
const CHANNEL_URL_REGEX = /^https?:\/\/(?:www\.)?sauceplus\.com\/channel\/([\w-]+)/i
const POST_URL_REGEX = /^https?:\/\/(?:www\.)?sauceplus\.com\/post\/([\w\d]+)$/

// this Floatplane API reference is somewhat useful
// https://jamamp.github.io/FloatplaneAPIDocs/SwaggerUI/

// Grayjay Desktop's .NET HTTP/2 client trips Cloudflare's bot check on sauceplus.com; the optional
// HttpImp package impersonates Chrome's TLS and HTTP/2 and passes it
const httpimp_package: unknown = Reflect.get(globalThis, "httpimp")
const api_http: HTTP = is_package(httpimp_package) ? httpimp_package : http
function is_package(value: unknown): value is HTTP {
    return value !== undefined && value !== null
}
const local_http = {
    GET(url: string, headers: HTTPHeaders, use_auth_client: boolean): BridgeHttpResponse<string> {
        return check_challenge(url, api_http.GET(url, { accept: "application/json", ...headers }, use_auth_client))
    },
    POST(url: string, body: string, headers: HTTPHeaders, use_auth_client: boolean): BridgeHttpResponse<string> {
        return check_challenge(url, api_http.POST(url, body, { accept: "application/json", ...headers }, use_auth_client))
    }
}
/** Cloudflare's interstitial: Grayjay solves it in a webview, then retries with cf_clearance */
function check_challenge(url: string, response: BridgeHttpResponse<string>): BridgeHttpResponse<string> {
    if (!response.isOk && response.body.includes("<title>Just a moment...</title>")) {
        throw new CaptchaRequiredException(url, response.body)
    }
    return response
}
// const local_utility = utility

let local_settings: Settings

/** State */
let local_state: State

function post_url(postId: string): string {
    return `${PLATFORM_URL}/post/${postId}`
}
function channel_url(creator_urlname: string, channel_urlname: string): string {
    return `${PLATFORM_URL}/channel/${creator_urlname}/home/${channel_urlname}`
}
function default_channel_url(creator: CreatorInfoResponse): string {
    const channel = creator.channels.find(c => c.id === creator.defaultChannel) ?? creator.channels[0]
    return channel_url(creator.urlname, channel?.urlname ?? "main")
}
/**
 * Cloudflare's cf_clearance cookie only holds for the user agent that solved the captcha.
 * Grayjay records that user agent but leaves applying it to the plugin.
 */
function user_agent(): string {
    // provided by Grayjay Android and Desktop, but missing from the plugin type definitions
    const captcha_user_agent: unknown = Reflect.get(bridge, "captchaUserAgent")
    return typeof captcha_user_agent === "string" && captcha_user_agent !== "" ? captcha_user_agent : DEFAULT_USER_AGENT
}
function user_url(userId: string): string {
    return `${PLATFORM_URL}/user/${userId}`
}

//#endregion

//#region source methods
const local_source: SauceplusSource = {
    enable,
    disable,
    saveState,
    getHome,
    isContentDetailsUrl,
    getContentDetails,
    getComments,
    getUserSubscriptions,
    getContentRecommendations,
    getPlaybackTracker,
    getSearchCapabilities,
    getSearchChannelContentsCapabilities,
    search,
    searchSuggestions,
    searchChannels,
    searchChannelContents,
    isChannelUrl,
    getChannel,
    getChannelCapabilities,
    getChannelContents,
}
init_source(local_source)
function init_source(local_source: SauceplusSource) {
    for (const method_key of Object.keys(local_source)) {
        // @ts-expect-error assign to readonly constant source object
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        source[method_key] = local_source[method_key]
    }
}
//#endregion

//#region enable
function enable(_conf: SourceConfig, settings: Settings, saved_state?: string | null) {
    local_settings = settings

    const client_id = http.getDefaultClient(true).clientId
    if (client_id === undefined) {
        throw new ScriptException("missing client id")
    }

    if (saved_state !== null && saved_state !== undefined) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const state: State = JSON.parse(saved_state)
        local_state = { ...state, client_id }
    } else {
        local_state = { client_id }
    }
}
function disable() {
    log(`${PLATFORM} log: disabling`)
}
function saveState() {
    return JSON.stringify(local_state)
}
//#endregion

//#region home
function getHome(): ContentPager {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException(`login to watch ${PLATFORM}`)
    }
    // like the site's browse page, the home feed covers every creator, not just subscriptions
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const creators: CreatorInfoResponse[] = JSON.parse(local_http.GET(CREATOR_SEARCH_URL, { "User-Agent": user_agent() }, true).body)
    return new HomePager(creators.map(c => c.id), 20)
}
//#endregion

//#region creator
function isChannelUrl(url: string): boolean {
    return CHANNEL_URL_REGEX.test(url)
}
function get_creator(channelUrl: string): CreatorInfoResponse {
    const urlname = channelUrl.match(CHANNEL_URL_REGEX)?.[1]
    if (!urlname) {
        throw new ScriptException(`Invalid channel URL: ${channelUrl}`)
    }

    const api_url = new URL(CREATOR_NAMED_URL)
    api_url.searchParams.set("creatorURL", urlname)

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const response: CreatorInfoResponse | CreatorInfoResponse[] = JSON.parse(local_http.GET(api_url.toString(), { "User-Agent": user_agent() }, true).body)
    const creator = Array.isArray(response) ? response[0] : response
    if (!creator?.id) {
        throw new ScriptException(`Channel not found: ${urlname}`)
    }
    return creator
}
function creator_to_channel(creator: CreatorInfoResponse): PlatformChannel {
    return new PlatformChannel({
        id: new PlatformID(PLATFORM, creator.id, plugin.config.id),
        name: creator.title,
        thumbnail: creator.icon?.path ?? "",
        banner: creator.cover?.path ?? "",
        subscribers: -1,
        description: creator.description,
        url: default_channel_url(creator),
        links: {}
    })
}
function getChannel(channelUrl: string): PlatformChannel {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException(`login to watch ${PLATFORM}`)
    }
    return creator_to_channel(get_creator(channelUrl))
}
function getChannelCapabilities() {
    return new ResultCapabilities([], [], [])
}
function getChannelContents(channelUrl: string, _type: unknown, _order: unknown, _filters: unknown): ContentPager {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException(`login to watch ${PLATFORM}`)
    }
    return new HomePager([get_creator(channelUrl).id], 10)
}
//#endregion

//#region user
function getUserSubscriptions(): string[] {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException("login to import subscriptions")
    }

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const response: SubscriptionResponse[] = JSON.parse(
        local_http.GET(SUBSCRIPTIONS_URL, { "User-Agent": user_agent() }, true).body
    )

    const channels: string[] = []

    for (const sub of response) {
        const creatorUrl = new URL(CREATOR_INFO_URL)
        creatorUrl.searchParams.set("id", sub.creator)

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const creator: CreatorInfoResponse = JSON.parse(
            local_http.GET(creatorUrl.toString(), { "User-Agent": user_agent() }, true).body
        )

        // a subscription covers every sub-channel of the creator
        if (creator.channels.length === 0) {
            channels.push(default_channel_url(creator))
        }
        for (const channel of creator.channels) {
            channels.push(channel_url(creator.urlname, channel.urlname))
        }
    }

    return channels
}
//#endregion

//#region search
function getSearchCapabilities(): ResultCapabilities<Filters, FilterOptions, FilterGroups, SauceplusSearchType> {
    return new ResultCapabilities([Type.Feed.Videos], [Type.Order.Chronological, "Oldest"], search_filter_groups())
}
function getSearchChannelContentsCapabilities(): ResultCapabilities<Filters, FilterOptions, FilterGroups, SauceplusChannelSearchType> {
    const content_types = [ContentTypeOptions.video, ContentTypeOptions.audio, ContentTypeOptions.picture, ContentTypeOptions.text]
    return new ResultCapabilities(
        [Type.Feed.Videos],
        [Type.Order.Chronological, "Oldest"],
        [...search_filter_groups(), filter_group("Content Type", "CONTENT_TYPE_FILTER", content_types, true)]
    )
}
function search_filter_groups(): FilterGroups {
    return [
        filter_group("Upload Date", "DATE_FILTER", [DateOptions.last_hour, DateOptions.today, DateOptions.last_week, DateOptions.last_month, DateOptions.last_year], false),
        filter_group("Duration", "DURATION_FILTER", [DurationOptions.short, DurationOptions.medium, DurationOptions.long], false)
    ]
}
function filter_group(name: string, id: Filters, options: FilterOptions[], is_multi_select: boolean): FilterGroups[number] {
    return new FilterGroup(name, options.map(option => new FilterCapability(option, option, option)), is_multi_select, id)
}
function searchSuggestions(query: string): string[] {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException(`login to search ${PLATFORM}`)
    }
    const url = new URL(CONTENT_SEARCH_URL)
    url.searchParams.set("text", query)
    url.searchParams.set("perPage", "5")

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const response: ContentSearchResponse = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
    return [...new Set(response.hits.map(hit => hit.document.title))]
}
function search(query: string, _type: SauceplusSearchType | null, order: Order | null, filters: OtherFilters | null): ContentPager {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException(`login to search ${PLATFORM}`)
    }
    return new GlobalSearchPager(query, 20, order, filters)
}
function searchChannels(query: string): ChannelPager {
    const url = new URL(CREATOR_SEARCH_URL)
    url.searchParams.set("search", query)

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const creators: CreatorInfoResponse[] = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
    return new ChannelPager(creators.map(creator_to_channel), false)
}
function searchChannelContents(
    channelUrl: string,
    query: string,
    _type: SauceplusChannelSearchType | null,
    order: Order | null,
    filters: FilterQuery<Filters> | null
): ContentPager {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException(`login to search ${PLATFORM}`)
    }
    const url = new URL(CREATOR_CONTENT_URL)
    url.searchParams.set("id", get_creator(channelUrl).id)
    url.searchParams.set("search", query)
    url.searchParams.set("limit", "20")
    set_search_params(url, order, filters, ["fromDuration", "toDuration"])
    const content_type_params = new Map<string, string>([
        [ContentTypeOptions.video, "hasVideo"],
        [ContentTypeOptions.audio, "hasAudio"],
        [ContentTypeOptions.picture, "hasPicture"],
        [ContentTypeOptions.text, "hasText"]
    ])
    for (const content_type of filters?.CONTENT_TYPE_FILTER ?? []) {
        const param = content_type_params.get(content_type)
        if (param !== undefined) {
            url.searchParams.set(param, "true")
        }
    }

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const response: CreatorVideosResponse | Post[] = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
    const posts = Array.isArray(response) ? response : response.blogPosts
    return new ContentPager(posts.map(create_platform_video).filter(x => x !== null), false)
}
/**
 * Sets the sort order and the upload date and duration filters.
 * The search endpoints name the duration bounds differently.
 */
function set_search_params(
    url: URL,
    order: Order | null,
    filters: Partial<Record<Filters, readonly string[]>> | null,
    [min_duration_param, max_duration_param]: readonly [string, string]
): void {
    if (order !== null) {
        url.searchParams.set("sort", order === "Oldest" ? "ASC" : "DESC")
    }

    const date_window_ms = upload_date_window_ms(filters?.DATE_FILTER?.[0])
    if (date_window_ms !== null) {
        url.searchParams.set("fromDate", new Date(Date.now() - date_window_ms).toISOString())
    }

    const { min, max } = duration_range_seconds(filters?.DURATION_FILTER?.[0])
    if (min !== undefined) {
        url.searchParams.set(min_duration_param, min.toString())
    }
    if (max !== undefined) {
        url.searchParams.set(max_duration_param, max.toString())
    }
}
function upload_date_window_ms(option: string | undefined): number | null {
    const hour = 60 * 60 * 1000
    const day = 24 * hour
    switch (option) {
        case DateOptions.last_hour:
            return hour
        case DateOptions.today:
            return day
        case DateOptions.last_week:
            return 7 * day
        case DateOptions.last_month:
            return 30 * day
        case DateOptions.last_year:
            return 365 * day
        default:
            return null
    }
}
function duration_range_seconds(option: string | undefined): { min?: number, max?: number } {
    switch (option) {
        case DurationOptions.short:
            return { max: 240 }
        case DurationOptions.medium:
            return { min: 240, max: 1200 }
        case DurationOptions.long:
            return { min: 1200 }
        default:
            return {}
    }
}
class GlobalSearchPager extends ContentPager {
    private page = 1
    constructor(
        private readonly query: string,
        private readonly per_page: number,
        private readonly order: Order | null,
        private readonly filters: OtherFilters | null
    ) {
        const response = GlobalSearchPager.fetch(query, 1, per_page, order, filters)
        super(response.hits.map(hit => create_platform_video_from_search(hit.document)).filter(x => x !== null), per_page < response.found)
    }
    private static fetch(query: string, page: number, per_page: number, order: Order | null, filters: OtherFilters | null): ContentSearchResponse {
        const url = new URL(CONTENT_SEARCH_URL)
        url.searchParams.set("text", query)
        url.searchParams.set("page", page.toString())
        url.searchParams.set("perPage", per_page.toString())
        set_search_params(url, order, filters, ["minDuration", "maxDuration"])

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: ContentSearchResponse = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
        return response
    }
    override nextPage(this: GlobalSearchPager) {
        this.page += 1
        const response = GlobalSearchPager.fetch(this.query, this.page, this.per_page, this.order, this.filters)
        this.results = response.hits.map(hit => create_platform_video_from_search(hit.document)).filter(x => x !== null)
        this.hasMore = this.page * this.per_page < response.found
        return this
    }
    override hasMorePagers(this: GlobalSearchPager): boolean {
        return this.hasMore
    }
}
function create_platform_video_from_search(doc: ContentSearchDocument): PlatformVideo | null {
    if (!doc.metadata.hasVideo) {
        return null
    }
    return new PlatformVideo({
        id: new PlatformID(PLATFORM, doc.id, plugin.config.id),
        name: doc.title,
        thumbnails: create_thumbnails(doc.thumbnail),
        author: new PlatformAuthorLink(
            new PlatformID(PLATFORM, `${doc.creator.id}:${doc.channel.id}`, plugin.config.id),
            doc.channel.title,
            channel_url(doc.creator.urlname, doc.channel.urlname),
            doc.channel.icon?.path ?? ""
        ),
        datetime: date_to_grayjay_datetime(new Date(doc.releaseDate)),
        duration: doc.metadata.videoDuration,
        viewCount: 0,
        url: post_url(doc.id),
        shareUrl: post_url(doc.id),
        isLive: false
    })
}
//#endregion

//#region comments
function getComments(url: string): CommentPager {
    const post_id = url.match(POST_URL_REGEX)?.[1]
    if (!post_id) {
        throw new ScriptException("Invalid URL")
    }
    return new SauceplusCommentPager(post_id, 20)
}
//#endregion

//#region recommendations
function getContentRecommendations(url: string): ContentPager {
    const post_id = url.match(POST_URL_REGEX)?.[1]
    if (!post_id) {
        return new ContentPager([], false)
    }

    const api_url = new URL(RELATED_URL)
    api_url.searchParams.set("id", post_id)

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const posts: Post[] = JSON.parse(local_http.GET(api_url.toString(), { "User-Agent": user_agent() }, true).body)
    return new ContentPager(posts.map(create_platform_video).filter(x => x !== null), false)
}
//#endregion

//#region playback
class SauceplusPlaybackTracker extends PlaybackTracker {
    private last_seconds = 0
    constructor(private readonly post_id: string, private readonly attachments: VideoAttachment[]) {
        super(60_000)
    }
    override onInit(seconds: number): void {
        const url = new URL(PROGRESS_URL)
        url.searchParams.set("ids[0]", this.post_id)
        url.searchParams.set("contentType", "blogPost")

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: ContentProgress[] = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
        // saved progress is a percentage of the post's first video
        const saved_percent = response.find(p => p.id === this.post_id)?.progress ?? 0
        const saved_seconds = saved_percent / 100 * (this.attachments[0]?.duration ?? 0)
        this.last_seconds = Math.max(seconds, saved_seconds)
        this.report(this.last_seconds)
    }
    override onProgress(seconds: number, is_playing: boolean): void {
        this.last_seconds = seconds
        if (is_playing) {
            this.report(seconds)
        }
    }
    override onConcluded(): void {
        this.report(this.last_seconds)
    }
    private report(seconds: number): void {
        for (const { id } of this.attachments) {
            local_http.POST(
                PROGRESS_URL,
                JSON.stringify({ id, contentType: "video", progress: Math.floor(seconds) }),
                { "Content-Type": "application/json", "User-Agent": user_agent() },
                true
            )
        }
    }
}
function getPlaybackTracker(url: string): PlaybackTracker | null {
    const post_id = url.match(POST_URL_REGEX)?.[1]
    if (!post_id) {
        return null
    }

    const api_url = new URL(POST_URL)
    api_url.searchParams.set("id", post_id)

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const response: PostResult = JSON.parse(local_http.GET(api_url.toString(), { "User-Agent": user_agent() }, true).body)
    if ("message" in response || !response.metadata.hasVideo || response.videoAttachments.length === 0) {
        return null
    }
    return new SauceplusPlaybackTracker(post_id, response.videoAttachments)
}
//#endregion

//#region content
function isContentDetailsUrl(url: string) {
    return POST_URL_REGEX.test(url)
}
function getContentDetails(url: string): PlatformContentDetails {
    if (!bridge.isLoggedIn()) {
        throw new LoginRequiredException(`login to watch ${PLATFORM}`)
    }
    const post_id = url.match(POST_URL_REGEX)?.[1]
    if (!post_id) {
        throw new ScriptException(`Invalid post URL: ${url}`)
    }

    const api_url = new URL(POST_URL)
    api_url.searchParams.set("id", post_id)

    const http_response = local_http.GET(api_url.toString(), { "User-Agent": user_agent() }, true)
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const response: PostResult = JSON.parse(http_response.body)

    if ("message" in response) {
        const api_message = response.message
        if (typeof api_message === "string") {
            throw new ScriptException(api_message)
        }
        throw new ScriptException(`Post ${post_id} returned an unexpected response`)
    }

    const metadata = response.metadata

    if (metadata.hasVideo) {
        if (metadata.hasAudio || metadata.hasPicture || metadata.hasGallery) {
            bridge.toast("Mixed content not supported by plugin; only showing video")
        }
        const videos = create_video_descriptor(response.videoAttachments)

        return new PlatformVideoDetails({
            id: new PlatformID(PLATFORM, post_id, plugin.config.id),
            name: response.title,
            description: response.text,
            thumbnails: create_thumbnails(response.thumbnail),
            author: new PlatformAuthorLink(
                new PlatformID(PLATFORM, response.channel.creator, plugin.config.id),
                response.channel.title,
                ChannelUrlFromBlog(response),
                response.channel.icon?.path ?? ""
            ),
            datetime: date_to_grayjay_datetime(new Date(response.releaseDate)),
            duration: metadata.videoDuration,
            url: post_url(response.id),
            shareUrl: post_url(response.id),
            isLive: false,
            video: videos,
            rating: new RatingLikesDislikes(response.likes, response.dislikes),
            subtitles: [],
            getContentRecommendations: () => getContentRecommendations(url)
        })
    }

    if (metadata.hasAudio) {
        throw new ScriptException("Audio content not supported")
    }

    if (metadata.hasPicture) {
        throw new ScriptException("Picture content not supported")
    }

    if (metadata.hasGallery) {
        throw new ScriptException("Gallery content not supported")
    }

    throw new ScriptException("Content type not supported")
}
//#endregion

//#region home
function create_thumbnails(thumbs: ParentImage | null): Thumbnails {
    if (thumbs == null)
        return new Thumbnails([])

    return new Thumbnails([thumbs, ...thumbs.childImages].map(
        (t) => new Thumbnail(t.path, t.height)
    ))
}

function create_platform_video(blog: PostResult): PlatformVideo | null {
    if ("metadata" in blog && blog.metadata.hasVideo) {
        return new PlatformVideo({
            id: new PlatformID(PLATFORM, blog.id, plugin.config.id),
            name: blog.title,
            thumbnails: create_thumbnails(blog.thumbnail),
            author: new PlatformAuthorLink(
                new PlatformID(PLATFORM, `${blog.channel.creator}:${blog.channel.id}`, plugin.config.id),
                blog.channel.title,
                ChannelUrlFromBlog(blog),
                blog.channel.icon?.path ?? ""
            ),
            datetime: date_to_grayjay_datetime(new Date(blog.releaseDate)),
            duration: blog.metadata.videoDuration,
            viewCount: 0,
            url: post_url(blog.id),
            shareUrl: post_url(blog.id),
            isLive: false
        })
    }

    // TODO: Support live videos
    // TODO: Images
    // TODO: Audio
    // TODO: Gallery
    // throw new ScriptException("The following blog has no video: " + blog.id);
    return null
}
function ChannelUrlFromBlog(blog: Post): string {
    return channel_url(blog.creator.urlname, blog.channel.urlname)
}

class HomePager extends ContentPager {
    private readonly creators: Record<string, CreatorStatus>
    constructor(private readonly creator_ids: string[], private readonly limit: number) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: CreatorVideosResponse = JSON.parse(local_http.POST(
            LIST_URL,
            JSON.stringify({ ids: creator_ids, limit }),
            { "Content-Type": "application/json", "User-Agent": user_agent() },
            true
        ).body)

        const creators: Record<string, CreatorStatus> = {}
        let has_more = false
        for (const data of response.lastElements) {
            creators[data.creatorId] = data
            has_more ||= data.moreFetchable
        }

        // Check for livestreams from the listed creators
        const livestreams = response.blogPosts.filter((post): post is PostWithLivestream => {
            if (post.creator.liveStream && !post.creator.liveStream.offline) {
                return true
            }
            return false
        }).map((post) => {
            const liveStreamUrl = `${PLATFORM_URL}/live/${post.creator.urlname}?id=${post.creator.liveStream.id}`
            return new PlatformVideo({
                id: new PlatformID(PLATFORM, post.creator.liveStream.id, plugin.config.id),
                name: `[LIVE] ${post.creator.liveStream.title}`,
                thumbnails: new Thumbnails([new Thumbnail(post.creator.liveStream.thumbnail?.path ?? "", 0)]),
                author: new PlatformAuthorLink(
                    new PlatformID(PLATFORM, post.creator.id, plugin.config.id),
                    post.creator.title,
                    channel_url(post.creator.urlname, post.channel.urlname),
                    post.creator.icon?.path ?? ""
                ),
                datetime: date_to_grayjay_datetime(new Date()),
                duration: 0,
                viewCount: 0,
                url: liveStreamUrl,
                shareUrl: liveStreamUrl,
                isLive: true
            })
        })

        const videoResults = response.blogPosts.map(create_platform_video).filter(x => x !== null)
        const results = [...livestreams, ...videoResults]

        super(results, has_more)
        this.creators = creators
    }
    override nextPage(this: HomePager) {
        const fetchAfter = Object.values(this.creators).map(c => ({
            creatorId: c.creatorId,
            blogPostId: c.blogPostId,
            moreFetchable: c.moreFetchable
        }))

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: CreatorVideosResponse = JSON.parse(local_http.POST(
            LIST_URL,
            JSON.stringify({ ids: this.creator_ids, limit: this.limit, fetchAfter }),
            { "Content-Type": "application/json", "User-Agent": user_agent() },
            true
        ).body)

        let has_more = false
        for (const data of response.lastElements) {
            this.creators[data.creatorId] = data
            has_more ||= data.moreFetchable
        }

        this.hasMore = has_more
        this.results = response.blogPosts.map(create_platform_video).filter(x => x !== null)
        return this
    }
    override hasMorePagers(this: HomePager): boolean {
        return this.hasMore
    }
}
//#endregion

//#region comment pagers
class SauceplusCommentPager extends CommentPager {
    private fetchAfter: string | null = null

    constructor(private postId: string, private limit: number) {
        const url = new URL(COMMENTS_URL)
        url.searchParams.set("blogPost", postId)
        url.searchParams.set("limit", limit.toString())
        url.searchParams.set("sortBy", "createdAt")
        url.searchParams.set("sortDirection", "DESC")

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: CommentResponse[] = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
        const results = response.map(comment => SauceplusCommentPager.createPlatformComment(postId, comment))

        super(results, response.length === limit)
        if (response.length > 0) {
            this.fetchAfter = response[response.length - 1]?.id ?? ""
        }
    }

    override nextPage(this: SauceplusCommentPager) {
        if (!this.fetchAfter) return this

        const url = new URL(COMMENTS_URL)
        url.searchParams.set("blogPost", this.postId)
        url.searchParams.set("limit", this.limit.toString())
        url.searchParams.set("sortBy", "createdAt")
        url.searchParams.set("sortDirection", "DESC")
        url.searchParams.set("fetchAfter", this.fetchAfter)

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: CommentResponse[] = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
        const results = response.map(comment => SauceplusCommentPager.createPlatformComment(this.postId, comment))

        this.hasMore = response.length === this.limit
        this.results = results
        if (response.length > 0) {
            this.fetchAfter = response[response.length - 1]?.id ?? ""
        }

        return this
    }

    private static createPlatformComment(postId: string, comment: CommentResponse): PlatformComment {
        return new PlatformComment({
            contextUrl: post_url(postId),
            author: new PlatformAuthorLink(
                new PlatformID(PLATFORM, comment.user.id, plugin.config.id),
                comment.user.username,
                user_url(comment.user.id),
                comment.user.profileImage?.path ?? ""
            ),
            message: comment.text,
            date: date_to_grayjay_datetime(new Date(comment.postDate)),
            rating: new RatingLikesDislikes(comment.likes, comment.dislikes),
            replyCount: comment.totalReplies,
            getReplies: () => new SauceplusReplyPager(postId, comment.id, 20)
        })
    }
}

class SauceplusReplyPager extends CommentPager {
    private lastReplyId: string | null = null

    constructor(private postId: string, private commentId: string, private limit: number) {
        const url = new URL(COMMENT_REPLIES_URL)
        url.searchParams.set("comment", commentId)
        url.searchParams.set("blogPost", postId)
        url.searchParams.set("limit", limit.toString())

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: CommentReply[] = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
        const results = response.map(reply => SauceplusReplyPager.createReplyComment(postId, reply))

        super(results, response.length === limit)
        if (response.length > 0) {
            this.lastReplyId = response[response.length - 1]?.id ?? null
        }
    }

    override nextPage(this: SauceplusReplyPager) {
        if (!this.lastReplyId) return this

        const url = new URL(COMMENT_REPLIES_URL)
        url.searchParams.set("comment", this.commentId)
        url.searchParams.set("blogPost", this.postId)
        url.searchParams.set("limit", this.limit.toString())
        url.searchParams.set("rid", this.lastReplyId)

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: CommentReply[] = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
        const results = response.map(reply => SauceplusReplyPager.createReplyComment(this.postId, reply))

        this.hasMore = response.length === this.limit
        this.results = results
        if (response.length > 0) {
            this.lastReplyId = response[response.length - 1]?.id ?? null
        }

        return this
    }

    private static createReplyComment(postId: string, reply: CommentReply): PlatformComment {
        return new PlatformComment({
            contextUrl: post_url(postId),
            author: new PlatformAuthorLink(
                new PlatformID(PLATFORM, reply.user.id, plugin.config.id),
                reply.user.username,
                user_url(reply.user.id),
                reply.user.profileImage?.path ?? ""
            ),
            message: reply.text,
            date: date_to_grayjay_datetime(new Date(reply.postDate)),
            rating: new RatingLikesDislikes(reply.likes, reply.dislikes),
            replyCount: 0,
            getReplies: () => new CommentPager([], false)
        })
    }
}

function create_video_source(
    duration: number,
    origin: string,
    variant: DeliveryVariant,
    media_type: MediaType
): VideoUrlSource | HLSSource {
    const with_modifier = <T extends VideoUrlSource | HLSSource>(source: T): T => {
        Reflect.set(source, "getRequestModifier", () => ({ allowByteSkip: true, modifyRequest: modify_request }))
        return source
    }
    switch (media_type) {
        case "flat":
            return with_modifier(new VideoUrlSource({
                width: variant.meta.video.width,
                height: variant.meta.video.height,
                container: variant.meta.video.mimeType,
                codec: variant.meta.video.codecSimple,
                name: variant.label,
                bitrate: variant.meta.video.bitrate.average,
                duration,
                url: `${origin}${variant.url}`
            }))
        case "hls.fmp4":
            return with_modifier(new HLSSource({
                name: variant.label,
                url: `${origin}${variant.url}`,
                duration,
                priority: false,
                language: Language.UNKNOWN
            }))
        case "hls.mpegts":
            return with_modifier(new HLSSource({
                name: variant.label,
                url: `${origin}${variant.url}`,
                duration,
                priority: false,
                language: Language.UNKNOWN
            }))
        default:
            throw assert_exhaustive(media_type, "unreachable")
    }
}
/**
 * The playlists name Floatplane's key server, which refuses a Sauce+ session; the same path on
 * www.sauceplus.com serves the key. Host is set explicitly because Grayjay Desktop's proxy keeps
 * the original Host when a modifier changes the URL, and drops it when the modifier sets headers.
 */
function modify_request(url: string): IRequest & { readonly options: Readonly<Record<string, unknown>> } {
    const target = new URL(url)
    if (target.hostname === "www.floatplane.com" && target.pathname === "/api/video/watchKey") {
        target.hostname = "www.sauceplus.com"
    }
    const on_site = target.hostname === "www.sauceplus.com"
    return {
        url: target.toString(),
        headers: { "Host": target.host, "Referer": `${PLATFORM_URL}/`, "Origin": PLATFORM_URL },
        options: {
            applyOtherHeaders: true,
            applyAuthClient: local_state.client_id,
            ...(on_site ? { impersonateTarget: "chrome136" } : {})
        }
    }
}
function create_video_descriptor(attachments: VideoAttachment[]): VideoSourceDescriptor {
    const media_type = get_format(local_settings.stream_format)
    return new VideoSourceDescriptor(attachments.flatMap((video) => {
        const url = new URL(DELIVERY_URL)
        url.searchParams.set("scenario", "onDemand")
        url.searchParams.set("entityId", video.id)
        url.searchParams.set("outputKind", media_type)

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const response: Delivery = JSON.parse(local_http.GET(url.toString(), { "User-Agent": user_agent() }, true).body)
        const streamSources = response.groups.flatMap((group) => {
            return group.variants.map((variant) => {
                const origin = group.origins[0]
                if (origin === undefined) {
                    throw new ScriptException("unreachable")
                }

                return create_video_source(
                    video.duration,
                    origin.url,
                    variant,
                    media_type
                )
            })
        })

        // If already using flat format, streaming sources are downloadable
        if (media_type === "flat") return streamSources

        // Also fetch flat MP4 download sources alongside HLS.
        // Floatplane provides native download URLs via scenario=download.
        //
        // HLS downloads currently fail in Grayjay because during the download
        // prepare phase, HLS manifest sources are expanded into
        // HLSVariantVideoUrlSource objects (via HLS.parseAndGetVideoSources),
        // which lose the original JSSource's requestModifier. When
        // downloadHlsSource() checks `source is JSSource`, it gets null,
        // so no auth modifier is applied to the encryption key fetch → 403.
        // See: VideoDownload.kt lines ~316-365 (prepare) vs ~662-670 (download).
        //
        // Workaround: provide flat MP4 sources alongside HLS with no priority
        // set on either, so Grayjay's download selector can pick the flat MP4.
        const dlUrl = new URL(DELIVERY_URL)
        dlUrl.searchParams.set("scenario", "download")
        dlUrl.searchParams.set("entityId", video.id)
        dlUrl.searchParams.set("outputKind", "flat")

        const dlHttp = local_http.GET(dlUrl.toString(), { "User-Agent": user_agent() }, true)
        // the lookup is rate limited (the site only makes it from its download dialog);
        // when it fails, play without download sources instead of failing the video
        if (!dlHttp.isOk) {
            return streamSources
        }
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const dlResponse: Delivery = JSON.parse(dlHttp.body)
        const dlSources = dlResponse.groups.flatMap((group) => {
            return group.variants.filter(v => v.enabled).map((variant) => {
                const origin = group.origins[0]
                if (origin === undefined) {
                    throw new ScriptException("unreachable")
                }

                return create_video_source(
                    video.duration,
                    origin.url,
                    variant,
                    "flat"
                )
            })
        })

        // dlSources first so Grayjay's download selector picks flat MP4
        // over HLS variants when both match at the same resolution
        return [...dlSources, ...streamSources]
    }))
}
//#endregion

//#region utilities
/**
 * Converts seconds to the timestamp format used in WebVTT
 * @param seconds 
 * @returns 
 */
function milliseconds_to_WebVTT_timestamp(milliseconds: number) {
    return new Date(milliseconds).toISOString().substring(11, 23)
}
function date_to_grayjay_datetime(date: Date): number {
    return date.getTime() / 1000
}
function get_format(setting: StreamFormat): MediaType {
    switch (setting) {
        case StreamFormat.HLS:
            return "hls.fmp4"
        case StreamFormat.LegacyHLS:
            return "hls.mpegts"
        case StreamFormat.FlatMP4:
            return "flat"
        default:
            throw assert_exhaustive(setting, "unreachable")
    }
}
function assert_exhaustive(value: never): void
function assert_exhaustive(value: never, exception_message: string): ScriptException
function assert_exhaustive(value: never, exception_message?: string): ScriptException | undefined {
    log([`${PLATFORM} log:`, value])
    if (exception_message !== undefined) {
        return new ScriptException(exception_message)
    }
    return
}
//#endregion

console.log(milliseconds_to_WebVTT_timestamp)
// export statements are removed during build step
// used for unit testing in script.test.ts
export { milliseconds_to_WebVTT_timestamp }
