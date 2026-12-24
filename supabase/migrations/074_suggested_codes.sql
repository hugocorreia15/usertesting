-- ============================================================
-- 074 – A code that a model proposed says so
-- ============================================================
-- WHY
-- A model on the evaluator's own computer can propose codes for open answers.
-- A person accepts each one, and from then on it counts like any other code.
-- Whoever reads the matrix or the export has to be able to tell the two apart.
--
-- WHAT
-- answer_codes.suggested_by is null for a code applied by hand, and otherwise
-- the name of the model that proposed it. Rows from before stay null, which is
-- true of them. It is written with the row and never changed: relabelling means
-- removing the code and applying it again. The policies stay as they are.
--
-- The proposals themselves are not stored, and nothing here reads an answer.
-- Goes to production before the site: the new page writes the column.

ALTER TABLE answer_codes
  ADD COLUMN suggested_by text
  CONSTRAINT answer_codes_suggested_by_length CHECK (char_length(suggested_by) BETWEEN 1 AND 100);

COMMENT ON COLUMN answer_codes.suggested_by IS
  'The model that proposed this code before a person accepted it. Null: applied by hand.';

CREATE OR REPLACE FUNCTION keep_suggested_by() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.suggested_by IS DISTINCT FROM OLD.suggested_by THEN
    RAISE EXCEPTION 'who suggested a code cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER answer_codes_keep_suggested_by
  BEFORE UPDATE ON answer_codes
  FOR EACH ROW EXECUTE FUNCTION keep_suggested_by();
