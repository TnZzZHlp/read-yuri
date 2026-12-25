import type { PlatformConfig } from "."
import type { SubtitlesFetcherFactories } from "../adapter/subtitles-switch"

export function aiFetcherFactories(
  _config: Pick<PlatformConfig, "createAiSubtitlesContext">,
): Pick<SubtitlesFetcherFactories, "ai"> {
  return {}
}
