import { shallowReactive } from 'vue'

export class RoomHistory {
  readonly back = shallowReactive<string[]>([])
  readonly forward = shallowReactive<string[]>([])

  visit(previous: string, next: string) {
    if (previous === next) return
    this.forward.length = 0
    if (previous) this.back.push(previous)
    if (this.back.length > 60) this.back.shift()
  }

  step(direction: 'back' | 'forward', current: string) {
    const stack = this[direction]
    while (stack.length) {
      const next = stack.pop()
      if (next && next !== current) {
        if (current) this[direction === 'back' ? 'forward' : 'back'].push(current)
        return next
      }
    }
  }

  forget(rid: string) {
    for (const stack of [this.back, this.forward]) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i] === rid || stack[i] === stack[i + 1]) stack.splice(i, 1)
      }
    }
  }
}
