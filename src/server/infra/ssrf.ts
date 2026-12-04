import type { LookupFunction } from 'node:net'
import dns from 'node:dns'
import net from 'node:net'
import { Agent } from 'undici'

/**
 * 去除 IP 字符串外层方括号与 IPv6 zone index，并统一转为小写。
 */
function normalizeIpInput(ip: string): string {
  let clean = ip.toLowerCase().trim()
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1)
  }
  const zoneIndex = clean.indexOf('%')
  if (zoneIndex !== -1) {
    clean = clean.slice(0, zoneIndex)
  }
  return clean
}

/**
 * 提取 IPv4-mapped IPv6 地址中的 IPv4 部分（支持点分十进制与十六进制形式）。
 */
export function extractIpv4FromMappedIpv6(address: string): string | null {
  const clean = normalizeIpInput(address)
  const match = /^(?:::ffff:|(?:0{1,4}:){5}ffff:)(.+)$/i.exec(clean)
  if (!match) {
    return null
  }

  const rest = match[1]
  if (net.isIPv4(rest)) {
    return rest
  }

  const parts = rest.split(':')
  if (parts.length === 2 && /^[\da-f]{1,4}$/.test(parts[0]) && /^[\da-f]{1,4}$/.test(parts[1])) {
    const high = Number.parseInt(parts[0], 16)
    const low = Number.parseInt(parts[1], 16)
    return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`
  }

  return null
}

/**
 * 判断 IPv4 地址是否属于私网、环回或链路本地保留网段。
 */
function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return false
  }
  const [a, b] = parts
  // 0.0.0.0/8 (当前网络)
  if (a === 0) return true
  // 10.0.0.0/8 (私网)
  if (a === 10) return true
  // 100.64.0.0/10 (运营商级 NAT)
  if (a === 100 && b >= 64 && b <= 127) return true
  // 127.0.0.0/8 (环回)
  if (a === 127) return true
  // 169.254.0.0/16 (链路本地 / 云 metadata)
  if (a === 169 && b === 254) return true
  // 172.16.0.0/12 (私网)
  if (a === 172 && b >= 16 && b <= 31) return true
  // 192.0.0.0/24 (IETF 协议分配)
  if (a === 192 && b === 0) return true
  // 192.168.0.0/16 (私网)
  if (a === 192 && b === 168) return true
  // 198.18.0.0/15 (基准测试)
  if (a === 198 && (b === 18 || b === 19)) return true
  // 224.0.0.0/4 (多播及保留)
  if (a >= 224) return true
  return false
}

/**
 * 判断 IP 地址（IPv4、IPv6 及 IPv4-mapped IPv6）是否属于私网、环回或链路本地保留网段。
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = normalizeIpInput(ip)

  const mappedIpv4 = extractIpv4FromMappedIpv6(clean)
  if (mappedIpv4) {
    return isPrivateOrReservedIpv4(mappedIpv4)
  }

  if (net.isIPv4(clean)) {
    return isPrivateOrReservedIpv4(clean)
  }
  if (!net.isIPv6(clean)) return false

  // IPv6 环回与未指定地址
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean === '::' || clean === '0:0:0:0:0:0:0:0') {
    return true
  }
  // fc00::/7 (唯一本地地址)
  if (clean.startsWith('fc') || clean.startsWith('fd')) return true
  // fe80::/10 (链路本地)
  if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
    return true
  }
  // 2001:db8::/32 (文档保留)
  if (clean.startsWith('2001:db8') || clean.startsWith('2001:0db8')) return true
  // ff00::/8 (多播)
  if (clean.startsWith('ff')) return true

  return false
}

const NON_PUBLIC_IPV4_RANGES = /^(?:192\.0\.2|192\.88\.99|198\.51\.100|203\.0\.113)\./
const NON_PUBLIC_IPV6_TRANSITION_RANGES = /^(?:2002:|2001:(?:0+:|:)|3fff:)/i

/**
 * 判断地址是否为公网单播 IP（拦截私网/环回/链路本地/CGNAT/IPv4-mapped IPv6/RFC 文档段与 IPv6 过渡网段）。
 */
export function isPublicIpAddress(address: string): boolean {
  const family = net.isIP(address)
  if (!family || isPrivateOrReservedIp(address)) {
    return false
  }
  if (extractIpv4FromMappedIpv6(address)) {
    return false
  }
  if (family === 4) {
    return !NON_PUBLIC_IPV4_RANGES.test(address)
  }
  // 公开 IPv6 单播地址（2000::/3），排除文档地址与封装 IPv4 流量的过渡网段。
  return /^[23][\da-f]{3}:/i.test(address) && !NON_PUBLIC_IPV6_TRANSITION_RANGES.test(address)
}

/**
 * 构造强制校验所有解析结果均为公网 IP 的 DNS lookup 函数，消除 DNS-rebinding TOCTOU。
 */
export function createPublicLookup(onBlocked: () => Error): LookupFunction {
  return (host, options, callback) => {
    dns.lookup(host, { ...options, all: true }, (error, addresses) => {
      if (error) {
        return callback(error, '')
      }
      const first = addresses[0]
      if (!first || addresses.some(({ address }) => !isPublicIpAddress(address))) {
        return callback(onBlocked(), '')
      }
      if (options.all) {
        callback(null, addresses)
      } else {
        callback(null, first.address, first.family)
      }
    })
  }
}

export interface CreateSsrfSafeAgentOptions {
  onBlocked: () => Error
  connections?: number
  headersTimeout?: number
  bodyTimeout?: number
}

/**
 * 创建内置公网 IP 校验 lookup 的 undici Agent，确保建连阶段阻止内网/保留地址。
 */
export function createSsrfSafeAgent(options: CreateSsrfSafeAgentOptions): Agent {
  return new Agent({
    connections: options.connections,
    headersTimeout: options.headersTimeout,
    bodyTimeout: options.bodyTimeout,
    connect: {
      lookup: createPublicLookup(options.onBlocked),
    },
  })
}
