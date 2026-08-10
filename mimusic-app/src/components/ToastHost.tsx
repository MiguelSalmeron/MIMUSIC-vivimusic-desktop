import { AnimatePresence, motion } from "framer-motion";
import { useToastStore } from "../lib/toast";

export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);

  return (
    <div className="toast-host">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className="toast"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.18 }}
          >
            {t.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
