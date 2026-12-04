import { useEffect, useMemo, useRef, useState } from 'react'
import { api, assertSuccess, type Comment, type User } from './api'

export type CommentTarget = { comment: Comment; root?: Comment }

type Posted = {
  localId: number
  comment: Comment
  parentId?: number
  afterId?: number
  existingIds: Set<number>
  confirmed: boolean
  observed: boolean
}
type CommentReaction = { value: Pick<Comment, 'liked' | 'likeCount'>; confirmed: boolean }
const noComments: Comment[] = []
const noPosts: Posted[] = []
const noReactions = new Map<number, CommentReaction>()

function thread(comments: Comment[], parentId?: number) {
  return parentId == null ? comments : comments.find((comment) => comment.commentId === parentId)?.replyList ?? noComments
}

function serverRow(comments: Comment[], post: Posted, claimed: Set<number>) {
  const rows = thread(comments, post.parentId)
  const { comment } = post
  if (comment.commentId > 0) return rows.find((row) => row.commentId === comment.commentId)
  if (post.confirmed) return rows.find((row) => !claimed.has(row.commentId) && !post.existingIds.has(row.commentId)
    && Number(row.userId) === comment.userId && row.content.trim() === comment.content)
}

function insertLocal(comments: Comment[], { comment, parentId, afterId }: Posted): Comment[] {
  if (parentId == null) {
    return comments[0]?.commentId === comment.commentId ? comments
      : [comment, ...comments.filter((row) => row.commentId !== comment.commentId)]
  }
  return comments.map((parent) => {
    if (parent.commentId !== parentId) return parent
    const replies = (parent.replyList ?? noComments).filter((row) => row.commentId !== comment.commentId)
    const index = afterId == null ? 0 : replies.findIndex((reply) => reply.commentId === afterId) + 1
    return { ...parent, replyList: [...replies.slice(0, index), comment, ...replies.slice(index)] }
  })
}

function applyReactions(comments: Comment[], edits: Map<number, CommentReaction>): Comment[] {
  if (!edits.size) return comments
  return comments.map((comment) => {
    const edit = edits.get(comment.commentId)
    const needsReplies = comment.replyList?.some((reply) => edits.has(reply.commentId))
    if (!edit && !needsReplies) return comment
    return { ...comment, ...edit?.value, replyList: needsReplies ? applyReactions(comment.replyList!, edits) : comment.replyList }
  })
}

export function useOptimisticDiscussion({ base, articleId, user, recommId }: {
  base?: Comment[]
  articleId?: number
  user: User | null
  recommId?: string
}) {
  const viewerId = user?.userId
  const scope = useMemo(() => ({ articleId, viewerId, posting: false, requests: new Set<AbortController>(),
    voting: new Set<number>() }), [articleId, viewerId])
  const live = useRef<typeof scope | null>(scope)
  live.current = scope
  const sequence = useRef(0)
  const [posts, setPosts] = useState<{ scope: typeof scope; rows: Posted[] }>()
  const [votes, setVotes] = useState<{ scope: typeof scope; rows: Map<number, CommentReaction> }>()
  const rows = base ?? noComments
  const local = posts?.scope === scope ? posts.rows : noPosts
  const reactions = votes?.scope === scope ? votes.rows : noReactions
  const matches = useMemo(() => {
    const claimed = new Set(local.flatMap((entry) => entry.comment.commentId > 0 ? [entry.comment.commentId] : []))
    const found = new Map<number, Comment>()
    for (const entry of local) {
      const row = serverRow(rows, entry, claimed)
      if (!row) continue
      claimed.add(row.commentId)
      found.set(entry.localId, row)
    }
    return found
  }, [local, rows])
  useEffect(() => {
    live.current = scope
    return () => {
      if (live.current === scope) live.current = null
      for (const request of scope.requests) request.abort()
    }
  }, [scope])

  useEffect(() => {
    const observed = local.flatMap((entry) => {
      const row = !entry.observed && matches.get(entry.localId)
      return row ? [[entry.localId, row] as const] : []
    })
    if (!observed.length) return
    const newlyObserved = new Map(observed)
    setPosts((previous) => previous?.scope === scope
      ? { scope, rows: previous.rows.map((entry) => newlyObserved.has(entry.localId)
        ? { ...entry, comment: newlyObserved.get(entry.localId)!, observed: true } : entry) } : previous)
  }, [local, matches, scope])

  useEffect(() => {
    if (!reactions.size) return
    const canonical = rows.flatMap((comment) => [comment, ...(comment.replyList ?? noComments)])
    const observed = canonical.filter((comment) => {
      const edit = reactions.get(comment.commentId)
      return edit?.confirmed && edit.value.liked === !!comment.liked && edit.value.likeCount === (comment.likeCount ?? 0)
    })
    if (!observed.length) return
    setVotes((previous) => {
      if (previous?.scope !== scope) return previous
      const next = new Map(previous.rows)
      for (const { commentId } of observed) {
        if (next.get(commentId) === reactions.get(commentId)) next.delete(commentId)
      }
      return { scope, rows: next }
    })
  }, [reactions, rows, scope])

  const visible = useMemo(() => {
    let comments = rows
    const ids = new Map<number, number>()
    const keys = new Map<number, number>()
    for (const entry of local) {
      const server = matches.get(entry.localId)
      const id = server?.commentId ?? entry.comment.commentId
      ids.set(entry.localId, id)
      keys.set(id, entry.localId)
      if (server) comments = insertLocal(comments, { ...entry, comment: server })
      else if (!entry.observed) comments = insertLocal(comments, entry)
    }
    return { comments: applyReactions(comments, reactions), ids, keys }
  }, [local, matches, reactions, rows])

  function updatePosts(change: (rows: Posted[]) => Posted[]) {
    setPosts((previous) => ({ scope, rows: change(previous?.scope === scope ? previous.rows : noPosts) }))
  }

  function post(content: string, authorId: number | undefined, target?: CommentTarget) {
    if (!user || !articleId || scope.posting) return
    const parentId = target?.root?.commentId ?? target?.comment.commentId
    const afterId = target?.root ? target.comment.commentId : undefined
    if (parentId != null && parentId <= 0) return
    const localId = --sequence.current
    const comment: Comment = {
      commentId: localId, articleId, userId: user.userId, username: user.username, avatar: user.avatar,
      content, gmtCreate: Date.now(), replyList: [], liked: false, likeCount: 0,
      replyToArticle: !target, replyToComment: !!target && !target.root, replyToSecondComment: !!target?.root,
      replyUsername: target?.comment.username, replyUserId: target?.comment.userId,
    }
    const entry: Posted = { localId, comment, parentId, afterId,
      existingIds: new Set(thread(visible.comments, parentId).map((row) => row.commentId)),
      confirmed: false, observed: false }
    const request = new AbortController()
    scope.posting = true
    scope.requests.add(request)
    updatePosts((previous) => [...previous, entry])

    const status = (async () => {
      const path = target?.root ? '/comment/replyToSecondComment' : target ? '/comment/replyToComment' : '/comment/replyToArticle'
      try {
        const response = await api<Partial<Comment> & { data?: Partial<Comment> } | null>(path, {
          method: 'POST', signal: request.signal, body: {
            articleId, content, recommId, replyUserId: target?.comment.userId ?? authorId,
            commentId: target?.comment.commentId, rootCommentId: target?.root?.commentId,
          },
        })
        assertSuccess(response)
        if (live.current !== scope || request.signal.aborted) return
        const row = response?.data ?? response
        const id = Number(row?.commentId)
        const accepted = Number.isSafeInteger(id) && id > 0 ? { ...comment, ...row, commentId: id } : comment
        updatePosts((previous) => previous.map((item) => item.localId === localId
          ? { ...item, comment: accepted, confirmed: true } : item))
        return { accepted: true } as const
      } catch (error) {
        if (live.current !== scope || request.signal.aborted) return
        updatePosts((previous) => previous.filter((item) => item.localId !== localId))
        return { accepted: false, error } as const
      } finally {
        scope.requests.delete(request)
        scope.posting = false
      }
    })()
    return { localId, status }
  }

  async function toggleLike(comment: Comment) {
    const id = comment.commentId
    if (id <= 0 || scope.voting.has(id)) return
    const request = new AbortController()
    const previous = reactions.get(id)
    const liked = !comment.liked
    const change = (value?: CommentReaction) => {
      setVotes((old) => {
        const rows = new Map(old?.scope === scope ? old.rows : noReactions)
        if (value) rows.set(id, value)
        else rows.delete(id)
        return { scope, rows }
      })
    }
    scope.voting.add(id)
    scope.requests.add(request)
    const value = { liked, likeCount: Math.max(0, (comment.likeCount ?? 0) + (liked ? 1 : -1)) }
    change({ value, confirmed: false })
    try {
      assertSuccess(await api(liked ? '/likeComment' : '/cancelForComment', {
        method: 'POST', body: { commentId: id }, signal: request.signal,
      }))
      if (live.current === scope && !request.signal.aborted) change({ value, confirmed: true })
    } catch (error) {
      if (live.current === scope && !request.signal.aborted) {
        change(previous)
        return { error }
      }
    } finally {
      scope.requests.delete(request)
      scope.voting.delete(id)
    }
  }

  return { ...visible, post, toggleLike, posting: local.some(({ confirmed }) => !confirmed) }
}
