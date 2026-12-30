import { inject, provide, useId, type InjectionKey } from 'vue'

const settingKey: InjectionKey<{ id: string; label: string }> = Symbol('setting')

export function provideSetting(props: { label: string }) {
  const id = useId()
  provide(settingKey, { id, get label() { return props.label } })
  return id
}

export function useSetting() {
  return inject(settingKey, undefined)
}
