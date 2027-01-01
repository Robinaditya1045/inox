import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Spade } from "lucide-react";
import { APIError } from "../../api/client";
import { gameService } from "../../services/game/game.service";
import { roomPath } from "../../utils/gamesLobby";
import { asForm, DEFAULT_SETTINGS, readForm } from "../../utils/poker/settings";
import { Alert } from "../common/Alert";
import { Button } from "../common/Button";
import { Modal } from "../common/Modal";
import { SwitchRow } from "../common/SwitchRow";
import { TextField } from "../common/TextField";
import { TableSettingsFields } from "./TableSettingsFields";
import styles from "./TableModal.module.css";

const CreateTableForm: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [form, setForm] = useState(() => asForm(DEFAULT_SETTINGS));
  const [nameError, setNameError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const { settings, errors } = readForm(form);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setFailure(null);
    // The server wants 3 to 100 bytes, and letters can be more than one.
    const bytes = new TextEncoder().encode(name.trim()).length;
    if (bytes < 3 || bytes > 100) {
      setNameError(
        bytes < 3 ? "Use at least 3 characters." : "That name is too long.",
      );
      return;
    }
    if (!settings) return;
    setIsCreating(true);
    try {
      const table = await gameService.createTable({
        name: name.trim(),
        is_private: isPrivate,
        settings: { ...settings, approve: isPrivate && settings.approve },
      });
      onClose();
      navigate(roomPath(table.id, "game"));
    } catch (err) {
      setFailure(
        err instanceof APIError && err.status < 500
          ? err.message
          : "The table couldn’t be made. Try again in a moment.",
      );
      setIsCreating(false);
    }
  };

  return (
    <form onSubmit={create} className={styles.form} noValidate>
      {failure && <Alert>{failure}</Alert>}
      <TextField
        label="Table name"
        name="table-name"
        autoComplete="off"
        autoFocus
        placeholder="Friday poker…"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setNameError(null);
        }}
        icon={<Spade size={16} />}
        error={nameError}
        maxLength={80}
        required
      />
      <SwitchRow
        label="Private table"
        description={
          isPrivate
            ? "Hidden from the list. People join by invite or with the link."
            : "Off: anyone on the Games page can see and join it."
        }
        checked={isPrivate}
        onChange={setIsPrivate}
      />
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
        <Button type="submit" isLoading={isCreating} disabled={!settings}>
          Create and open
        </Button>
      </div>
    </form>
  );
};

export const CreateTableModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title="Create a table"
    description="You can invite people once you’re there."
  >
    <CreateTableForm onClose={onClose} />
  </Modal>
);
