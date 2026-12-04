interface NoticeProps {
  message: string;
  /** Present only when trying again is meaningful. */
  onRetry?: () => void;
  onDismiss: () => void;
}

/** In-page error notice. Labeled by its visible heading; announced as an alert. */
export function Notice({ message, onRetry, onDismiss }: NoticeProps) {
  return (
    <div role="alert" aria-labelledby="notice-heading" className="notice notice-error">
      <strong id="notice-heading" className="notice-heading">
        Input problem
      </strong>
      <p className="notice-message">{message}</p>
      <div className="notice-actions">
        {onRetry ? (
          <button type="button" className="btn" onClick={onRetry}>
            Try again
          </button>
        ) : null}
        <button type="button" className="btn" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
