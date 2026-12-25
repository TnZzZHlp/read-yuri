import { useQuery } from "@tanstack/react-query"
import { useAtomValue } from "jotai"
import { env } from "@/env"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { getBlogLocaleFromUILanguage, getLatestBlogDate } from "@/utils/blog"
import { version } from "../../package.json"

export function useLatestBlogPostQuery() {
  const uiLanguage = useAtomValue(configFieldsAtomMap.uiLanguage)
  const blogLocale = getBlogLocaleFromUILanguage(uiLanguage)

  return useQuery({
    queryKey: ["latest-blog-post", blogLocale],
    queryFn: () => getLatestBlogDate(`${env.WXT_WEBSITE_URL}/api/blog/latest`, blogLocale, version),
  })
}
