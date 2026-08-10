import type { ReactNode } from "react";
import { Link } from "react-router-dom";

type Props = {
  icon?: ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
};

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  actionTo,
  onAction,
}: Props) {
  return (
    <div className="empty-state premium-empty">
      {icon && <div className="empty-icon" aria-hidden>{icon}</div>}
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {actionLabel && actionTo && (
        <Link className="btn" to={actionTo}>{actionLabel}</Link>
      )}
      {actionLabel && onAction && !actionTo && (
        <button type="button" className="btn" onClick={onAction}>{actionLabel}</button>
      )}
    </div>
  );
}
