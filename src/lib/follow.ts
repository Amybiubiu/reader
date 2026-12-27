import { api, assertSuccess } from './api'
import { recordReviewAction } from './store-review'

export async function setUserFollow(followUserId: number, follow: boolean, recommId?: string) {
  const result = await api<boolean | { success?: boolean }>(follow ? '/follow' : '/cancelFollow', {
    method: 'POST', body: { followUserId, recommId },
  })
  assertSuccess(typeof result === 'object' && result?.success === false ? false : result)
  if (follow) recordReviewAction('follow', followUserId)
}
