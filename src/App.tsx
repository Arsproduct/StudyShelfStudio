import { BookOpen } from 'lucide-react';
import { motion } from 'motion/react';

export function App() {
  return (
    <main className="min-h-dvh flex items-center justify-center p-6 bg-bg text-ink">
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="w-full max-w-md rounded-2xl bg-surface border border-border p-6 shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-brand/10 text-brand flex items-center justify-center">
            <BookOpen className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">StudyShelf Studio</h1>
            <p className="text-sm text-ink-muted">Local-First Adaptive Learning Platform</p>
          </div>
        </div>
      </motion.section>
    </main>
  );
}
