import { describe, expect, it } from 'vitest'
import { MSX_MACHINES, includesMsx1 } from './msxgl-consts'

describe('includesMsx1', () => {
  it('is true for exactly the machine ranges that include MSX1', () => {
    const answers = Object.fromEntries(MSX_MACHINES.map((m) => [m.value, includesMsx1(m.value)]))
    expect(answers).toEqual({
      '1': true,
      '2': false,
      '2P': false,
      TR: false,
      '12': true,
      '22P': false,
      '122P': true,
      '2K': false,
      '0': false
    })
  })
})
