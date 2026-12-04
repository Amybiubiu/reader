import { type Article } from './api'

export type ArticleVote = 'like' | 'dislike'
export type ArticleReaction = Pick<Article, 'liked' | 'disliked' | 'likeCnt'>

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
