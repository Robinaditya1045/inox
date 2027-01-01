import React, { useState } from "react";
import { Alert } from "../common/Alert";
import { Button } from "../common/Button";
import { Modal } from "../common/Modal";
import styles from "./TableModal.module.css";

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  text: string;
  /** What the button that does it says */
  action: string;
  /** A rejection keeps the question open */
  onConfirm: () => void | Promise<void>;
}

/** Asks before something that can't be taken back. */
export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  title,
  text,
  action,
  onConfirm,
}) => {
  const [isBusy, setIsBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const close = () => {
    setFailed(false);
    onClose();
  };
  const confirm = async () => {
    setIsBusy(true);
    setFailed(false);
    try {
      await onConfirm();
      close();
    } catch {
      setFailed(true);
    } finally {
      setIsBusy(false);
    }
  };
  return (
    <Modal isOpen={isOpen} onClose={close} title={title} description={text}>
      <div className={styles.form}>
        {failed && <Alert>That didn’t work. Try again in a moment.</Alert>}
        <div className={styles.footer}>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isLoading={isBusy}
            onClick={() => void confirm()}
          >
            {action}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
