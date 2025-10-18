export const randomInRange = (min: number, max: number): number =>
  Math.random() * (max - min) + min

export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))
