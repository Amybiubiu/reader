import { translate } from '../lib/i18n'

const englishNames: Record<string, string> = {
  科技: 'Technology', 开发: 'Development', 产品: 'Product', 工具: 'Tools',
  文学: 'Literature', 创业: 'Startups', 投资: 'Investing', 商业: 'Business',
  科学: 'Science', 设计: 'Design', 人文: 'Humanities',
}

export function interestName(name: string, locale: 'en' | 'zh-CN') {
  return translate(locale, name, englishNames[name] ?? name)
}
