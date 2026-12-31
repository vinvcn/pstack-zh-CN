import { commandMapper as mapper } from '../plugin-shared/build.mjs'

export const prefix = 'zh-pstack-'
export const commandMapper = names => mapper(names, '/' + prefix)
