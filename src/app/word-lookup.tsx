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
  const [sentenceTranslation, setSentenceTranslation] = useState<string | null>()
  const { word, meaning } = request
  const lookupPending = !!request.translationText && sentenceTranslation === undefined
  const translation = request.translation || sentenceTranslation || undefined

  function toggleCollection() {
    const next = !collected
    try {
      request.onSetCollected(next, word ? meaning : translation ?? '')
      setCollected(next)
      if (!next) setSavedContexts([])
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }

  return <>
    <ArticleVocabularyDialog {...request} collected={collected} savedContexts={savedContexts} translation={translation}
      lookupPending={lookupPending} failed={failed} onClose={router.back} onToggleCollection={toggleCollection} />
    {lookupPending && !!request.translationText && <VocabularyTranslationAttempt text={request.translationText}
      onFinished={(value) => setSentenceTranslation(value ?? null)} />}
  </>
}
