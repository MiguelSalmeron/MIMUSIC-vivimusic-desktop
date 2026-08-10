import { AnimatePresence, motion } from "framer-motion";
import { useStore } from "../lib/store";
import { KaraokeView } from "../views/KaraokeView";

export function KaraokeOverlay() {
  const isOpen = useStore((s) => s.isKaraokeOpen);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="karaoke-fullscreen-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
        >
          <KaraokeView />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
