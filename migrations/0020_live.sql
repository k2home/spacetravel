-- Announces changes on the channel "live". The payload names who should look again, never the data.
CREATE FUNCTION live_notify(topic text, scope text, id text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_notify('live', json_build_object('topic', topic, 'scope', scope, 'id', id)::text);
$$;
--> statement-breakpoint
CREATE FUNCTION live_world_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM live_notify('events', 'player', NEW.aggregate_id);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER world_events_live AFTER INSERT ON world_events
  FOR EACH ROW WHEN (NEW.aggregate_type = 'player') EXECUTE FUNCTION live_world_event();
--> statement-breakpoint
CREATE FUNCTION live_chat_message() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  message chat_messages := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  IF message.crew_id IS NOT NULL THEN
    PERFORM live_notify('crew', 'crew', message.crew_id::text);
  ELSIF message.recipient_id IS NULL THEN
    PERFORM live_notify('chat', 'all', NULL);
  ELSE
    PERFORM live_notify('social', 'player', message.recipient_id::text);
    -- The sender does not learn that a message was read.
    IF TG_OP <> 'UPDATE' THEN
      PERFORM live_notify('social', 'player', message.sender_id::text);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER chat_messages_live AFTER INSERT OR UPDATE OR DELETE ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION live_chat_message();
--> statement-breakpoint
CREATE FUNCTION live_friendship() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  friendship friendships := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  PERFORM live_notify('social', 'player', friendship.requester_id::text);
  PERFORM live_notify('social', 'player', friendship.addressee_id::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER friendships_live AFTER INSERT OR UPDATE OR DELETE ON friendships
  FOR EACH ROW EXECUTE FUNCTION live_friendship();
--> statement-breakpoint
CREATE FUNCTION live_crew_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM live_notify('crew', 'crew', NEW.crew_id::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_log_live AFTER INSERT ON crew_log
  FOR EACH ROW EXECUTE FUNCTION live_crew_row();
--> statement-breakpoint
CREATE TRIGGER crew_transactions_live AFTER INSERT ON crew_transactions
  FOR EACH ROW EXECUTE FUNCTION live_crew_row();
--> statement-breakpoint
-- Joining, leaving and requests also concern a player who is not or no longer a member.
CREATE FUNCTION live_crew_player() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM live_notify('crew', 'player', OLD.player_id::text);
    PERFORM live_notify('crew', 'crew', OLD.crew_id::text);
  ELSE
    PERFORM live_notify('crew', 'player', NEW.player_id::text);
    PERFORM live_notify('crew', 'crew', NEW.crew_id::text);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_members_live AFTER INSERT OR UPDATE OR DELETE ON crew_members
  FOR EACH ROW EXECUTE FUNCTION live_crew_player();
--> statement-breakpoint
CREATE TRIGGER crew_requests_live AFTER INSERT OR DELETE ON crew_requests
  FOR EACH ROW EXECUTE FUNCTION live_crew_player();
--> statement-breakpoint
CREATE TRIGGER crew_exclusions_live AFTER INSERT OR UPDATE ON crew_exclusions
  FOR EACH ROW EXECUTE FUNCTION live_crew_player();
--> statement-breakpoint
CREATE FUNCTION live_crew_storage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM live_notify('crew', 'crew', NEW.owner_id);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_storage_live AFTER UPDATE ON inventory_containers
  FOR EACH ROW WHEN (NEW.owner_type = 'crew') EXECUTE FUNCTION live_crew_storage();
