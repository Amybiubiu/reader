import { Redirect, router } from 'expo-router'
import { useEffect, useState } from 'react'
import { ArticleVocabularyDialog, useVocabularySheet, VocabularyTranslationAttempt, type ArticleVocabularyRequest } from '../components/ArticleVocabularyDialog'

export default function WordLookup() {
  const [request, setRequest] = useVocabularySheet()
  useEffect(() => () => setRequest((current) => current === request ? undefined : current), [request, setRequest])
  if (!request) return <Redirect href="/" />
  return <LookupSheet request={request} />
}

function LookupSheet({ request }: { request: ArticleVocabularyRequest }) {
  const [collected, setCollected] = useState(request.collected)
  const [savedContexts, setSavedContexts] = useState(request.savedContexts)
  const [failed, setFailed] = useState(false)
  const [result, setResult] = useState<string | null>()
  const lookupPending = !!request.translationText && result === undefined
  const meaning = request.meaning || (request.word ? result ?? '' : '')
  const translation = request.translation || (request.word ? undefined : result ?? undefined)

  function toggleCollection() {
    const next = !collected
    try {
      request.onSetCollected(next, request.word ? meaning : translation ?? '')
      setCollected(next)
      if (!next) setSavedContexts([])
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  return <>
    <ArticleVocabularyDialog {...request} collected={collected} savedContexts={savedContexts} meaning={meaning} translation={translation}
      lookupPending={lookupPending} failed={failed} onClose={router.back} onToggleCollection={toggleCollection} />
    {lookupPending && !!request.translationText && <VocabularyTranslationAttempt text={request.translationText}
      onFinished={(value) => setResult(value ?? null)} />}
  </>
}
