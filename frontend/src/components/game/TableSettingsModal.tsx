import React, { useState } from "react";
import { APIError } from "../../api/client";
import { useToast } from "../../hooks/useToast";
import { gameService } from "../../services/game/game.service";
import type { GameState } from "../../types/game";
import { asForm, readForm } from "../../utils/poker/settings";
import { Alert } from "../common/Alert";
import { Button } from "../common/Button";
import { Modal } from "../common/Modal";
import { TableSettingsFields } from "./TableSettingsFields";
import styles from "./TableModal.module.css";

interface TableSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: GameState;
  isPrivate: boolean;
}

const TableSettingsForm: React.FC<Omit<TableSettingsModalProps, "isOpen">> = ({
  onClose,
  state,
  isPrivate,
}) => {
  const { toast } = useToast();
  const [form, setForm] = useState(() =>
    asForm(state.next_settings ?? state.settings),
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const { settings, errors } = readForm(form);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setFailure(null);
    setIsSaving(true);
    try {
      await gameService.changeSettings(state.id, settings);
      toast({
        tone: "success",
        title: "Settings saved",
        description: state.session
          ? "They count from the next hand on."
          : undefined,
      });
      onClose();
    } catch (err) {
      setFailure(
        err instanceof APIError && err.status < 500
          ? err.message
          : "The settings couldn’t be saved. Try again in a moment.",
      );
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={save} className={styles.form} noValidate>
      {failure && <Alert>{failure}</Alert>}
      <TableSettingsFields
        form={form}
        errors={errors}
        onChange={setForm}
        isPrivate={isPrivate}
      />
      <div className={styles.footer}>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" isLoading={isSaving} disabled={!settings}>
          Save
        </Button>
      </div>
    </form>
  );
};

export const TableSettingsModal: React.FC<TableSettingsModalProps> = ({
  isOpen,
  onClose,
  ...rest
}) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title="Table settings"
    description={
      rest.state.session
        ? "Changes count from the next hand on. Nobody’s chips change."
        : undefined
    }
  >
    <TableSettingsForm onClose={onClose} {...rest} />
  </Modal>
);
