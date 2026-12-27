// 协议内容索引
import privacy from './privacy'
import user from './user'
import deleteAccount from './deleteAccount'
export interface ProtocolContent {
  title: string
  content: string
}

// 协议类型映射
export const protocols: Record<string, ProtocolContent> = {
  privacy,
  user,
  deleteAccount
}

// 获取协议内容
export function getProtocol(type: string): ProtocolContent | null {
  return protocols[type] || null
}

// 默认协议（隐私政策）
export const defaultProtocol = privacy
