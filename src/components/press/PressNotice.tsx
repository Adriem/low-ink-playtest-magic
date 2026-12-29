import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import './PressNotice.css';

/** Announce a problem without interrupting work on the press. */
const PressNotice = ({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) => {
  const { t } = useTranslation();

  return (
    <div className="press-notice" role="alert">
      <button type="button" className="icon-button" aria-label={t('press.dismiss')} onClick={onDismiss}>
        ×
      </button>
      {children}
    </div>
  );
};

export default PressNotice;
