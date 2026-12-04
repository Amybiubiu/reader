import { Redirect, router } from 'expo-router'
import { useEffect, useState } from 'react'
import { ArticleVocabularyDialog, useVocabularySheet } from '../components/ArticleVocabularyDialog'

export default function WordLookup() {
  const [request, setRequest] = useVocabularySheet()
  const [failed, setFailed] = useState(false)
  useEffect(() => () => setRequest((current) => current === request ? undefined : current), [request, setRequest])
  if (!request) return <Redirect href="/" />

  function confirm(action: () => void) {
    try {
      action()
      router.back()
    } catch {
      setFailed(true)
    }
  }

  return <ArticleVocabularyDialog {...request} failed={failed} onClose={router.back}
    onSave={(meaning) => confirm(() => request.onSave(meaning))} onRemove={() => confirm(request.onRemove)} />
}
