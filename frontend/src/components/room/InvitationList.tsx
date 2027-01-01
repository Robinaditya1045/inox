import React from "react";
import { Check, X } from "lucide-react";
import { useInvitationActions } from "../../hooks/useInvitationActions";
import type { RoomInvitation } from "../../types/room";
import { stagger } from "../../utils/motion";
import { Avatar } from "../common/Avatar";
import { Badge } from "../common/Badge";
import { Button } from "../common/Button";
import styles from "./InvitationList.module.css";

/** Pending invitations with their answers. Nothing at all when there are none. */
export const InvitationList: React.FC<{ invitations: RoomInvitation[] }> = ({
  invitations,
}) => {
  const invites = useInvitationActions();
  if (invitations.length === 0) return null;

  return (
    <section className={styles.section} aria-labelledby="pending-invites">
      <div className={styles.header}>
        <h2 id="pending-invites">Pending invitations</h2>
        <Badge variant="attention" pop>
          {invitations.length}
        </Badge>
      </div>

      <div className={styles.list}>
        {invitations.map((inv, i) => (
          <div key={inv.id} className={styles.invite} style={stagger(i)}>
            <Avatar
              username={inv.room_name || "Private Room"}
              shape="square"
              size="md"
            />
            <div className={styles.text}>
              <span className={styles.name}>
                {inv.room_name || "Private Room"}
              </span>
              <span className={styles.from}>
                Invited by @{inv.inviter_name || "someone"}
              </span>
            </div>

            <div className={styles.actions}>
              <Button
                variant="secondary"
                size="sm"
                icon={<X size={14} />}
                isLoading={invites.isBusy(inv, "decline")}
                disabled={invites.isBusy(inv, "accept")}
                onClick={() => invites.decline(inv)}
              >
                Decline
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<Check size={14} />}
                isLoading={invites.isBusy(inv, "accept")}
                disabled={invites.isBusy(inv, "decline")}
                onClick={() => invites.accept(inv)}
              >
                Accept
              </Button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
