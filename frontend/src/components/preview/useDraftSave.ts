import { useEffect, useRef, useState } from 'react';

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export function useDraftSave<T>(onSave: (draft: T) => Promise<void>, delay: number) {
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState('');
  const pending = useRef<{ value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const revision = useRef(0);
  const mounted = useRef(true);
  const save = useRef(onSave);
  save.current = onSave;

  function flush() {
    clearTimeout(timer.current);
    const draft = pending.current;
    if (!draft) return;
    pending.current = null;
    const version = revision.current;
    if (mounted.current) setSaveState('saving');
    void save.current(draft.value).then(() => {
      if (mounted.current && version === revision.current) setSaveState('saved');
    }).catch((error: unknown) => {
      if (!mounted.current || version !== revision.current) return;
      pending.current = draft;
      setSaveError(error instanceof Error ? error.message : 'Không thể lưu thay đổi.');
      setSaveState('error');
    });
  }

  function schedule(value: T, immediately = false) {
    clearTimeout(timer.current);
    revision.current++;
    pending.current = { value };
    setSaveState('dirty');
    if (immediately) flush();
    else timer.current = setTimeout(flush, delay);
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      flush();
    };
  }, []);

  return { saveState, saveError, schedule, flush };
}
