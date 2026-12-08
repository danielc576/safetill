/*
 * Site configuration — the ONLY file to edit to turn on analytics and ads.
 * Empty values are safe: the matching feature stays off (ad slots hide themselves).
 *
 *  analytics.gtmId -> "GTM-XXXXXXX" (Tag Manager container, GA4 configured inside it), or
 *  analytics.ga4Id -> "G-XXXXXXXXXX" (GA4 > Admin > Data streams) to load GA4 directly. GTM wins if both are set.
 *  ads.client      -> "ca-pub-XXXXXXXXXXXXXXXX" (also in <meta name="google-adsense-account"> and ads.txt)
 *  ads.slots.*     -> numeric ad-unit IDs (AdSense > Ads > By ad unit); keys match data-ad="..." in HTML
 *  affiliates.*   -> { url: 'https://…', label: '…' }; empty url = link hidden. Shown only where it matches the advice.
 *  consent.mode    -> 'google-cmp' once AdSense > Privacy & messaging > European regulations message is published
 */
window.SITE_CONFIG = {
  siteName: 'SafeTill',
  siteUrl: 'https://safetill.xyz', // used in share captions

  analytics: { gtmId: 'GTM-KZ4CGH4R', ga4Id: '' }, // GA4 tags live inside the GTM container

  ads: {
    enabled: true,
    client: '',
    autoAds: false,
    slots: {
      inFeed: '',
      footer: ''
    }
  },

  // X/Twitter handle without @, once registered: share posts then mention it.
  social: { x: '' },

  affiliates: {
    hardwareWallet: { url: '', label: 'Compare hardware wallets' }
  },

  consent: {
    mode: 'builtin', // 'builtin' | 'google-cmp' | 'none'
    bannerEverywhere: false
  }
};
