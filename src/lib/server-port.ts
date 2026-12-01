export function getServerPort(dev: boolean): number {
  return Number.parseInt(process.env.PORT || (dev ? '4410' : '4400'), 10)
}
