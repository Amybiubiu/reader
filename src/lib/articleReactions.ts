import { api, assertSuccess, type Article } from './api'
import { recordReviewAction } from './store-review'

export type ArticleVote = 'like' | 'dislike'
export type ArticleReaction = Pick<Article, 'liked' | 'disliked' | 'likeCnt'>

export async function sendArticleReaction(path: string, articleId: number, recommId: string | undefined, signal: AbortSignal) {
  assertSuccess(await api(path, { method: 'POST', body: { articleId, recommId }, signal }))
  if (path === '/like' && !signal.aborted) recordReviewAction('like', articleId)
}

export function nextArticleReaction(article: ArticleReaction, vote: ArticleVote) {
  const cancel = vote === 'like' ? article.liked : article.disliked
  const liked = vote === 'like' && !cancel
  return {
    path: cancel ? '/cancel' : '/' + vote,
    value: {
      liked,
      disliked: vote === 'dislike' && !cancel,
      likeCnt: Math.max(0, (article.likeCnt ?? 0) + Number(liked) - Number(!!article.liked)),
    },
  }
}
