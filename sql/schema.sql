--
-- PostgreSQL database dump
--

\restrict GsWt7hClz4BCsa1EEWvJiGcTbzbENENLF816Kv3G9WIb1DZRvXM3jnTMfTmuSYO

-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.3

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: ladno_student; Type: SCHEMA; Schema: -; Owner: postgres
--

CREATE SCHEMA ladno_student;


ALTER SCHEMA ladno_student OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: debate_arguments; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.debate_arguments (
    room_code text NOT NULL,
    round_number smallint NOT NULL,
    user_id integer NOT NULL,
    body character varying(500) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT debate_arguments_body_check CHECK ((char_length(btrim((body)::text)) > 0)),
    CONSTRAINT debate_arguments_round_number_check CHECK (((round_number >= 1) AND (round_number <= 3)))
);


ALTER TABLE ladno_student.debate_arguments OWNER TO postgres;

--
-- Name: members; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.members (
    id integer NOT NULL,
    room_code text NOT NULL,
    user_id integer NOT NULL,
    can_vote boolean DEFAULT true NOT NULL,
    voted boolean DEFAULT false NOT NULL,
    last_seen timestamp with time zone DEFAULT now() NOT NULL,
    favorite boolean DEFAULT false NOT NULL
);


ALTER TABLE ladno_student.members OWNER TO postgres;

--
-- Name: members_id_seq; Type: SEQUENCE; Schema: ladno_student; Owner: postgres
--

CREATE SEQUENCE ladno_student.members_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE ladno_student.members_id_seq OWNER TO postgres;

--
-- Name: members_id_seq; Type: SEQUENCE OWNED BY; Schema: ladno_student; Owner: postgres
--

ALTER SEQUENCE ladno_student.members_id_seq OWNED BY ladno_student.members.id;


--
-- Name: messages; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.messages (
    id integer NOT NULL,
    room_code text NOT NULL,
    user_id integer NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT messages_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 500)))
);


ALTER TABLE ladno_student.messages OWNER TO postgres;

--
-- Name: messages_id_seq; Type: SEQUENCE; Schema: ladno_student; Owner: postgres
--

CREATE SEQUENCE ladno_student.messages_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE ladno_student.messages_id_seq OWNER TO postgres;

--
-- Name: messages_id_seq; Type: SEQUENCE OWNED BY; Schema: ladno_student; Owner: postgres
--

ALTER SEQUENCE ladno_student.messages_id_seq OWNED BY ladno_student.messages.id;


--
-- Name: options; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.options (
    id integer NOT NULL,
    room_code text NOT NULL,
    creator_id integer NOT NULL,
    title text NOT NULL,
    description text NOT NULL
);


ALTER TABLE ladno_student.options OWNER TO postgres;

--
-- Name: options_id_seq; Type: SEQUENCE; Schema: ladno_student; Owner: postgres
--

CREATE SEQUENCE ladno_student.options_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE ladno_student.options_id_seq OWNER TO postgres;

--
-- Name: options_id_seq; Type: SEQUENCE OWNED BY; Schema: ladno_student; Owner: postgres
--

ALTER SEQUENCE ladno_student.options_id_seq OWNED BY ladno_student.options.id;


--
-- Name: room_fortune; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.room_fortune (
    room_code text NOT NULL,
    option_id integer NOT NULL,
    mode text NOT NULL,
    CONSTRAINT room_fortune_mode_check CHECK ((mode = ANY (ARRAY['all'::text, 'top3'::text])))
);


ALTER TABLE ladno_student.room_fortune OWNER TO postgres;

--
-- Name: rooms; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.rooms (
    code text NOT NULL,
    owner_id integer NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    method text NOT NULL,
    minutes integer NOT NULL,
    state text DEFAULT 'lobby'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    ends_at timestamp with time zone,
    theme text DEFAULT 'lilac'::text NOT NULL,
    seconds smallint DEFAULT 0 NOT NULL,
    voter_limit smallint,
    debate_round smallint,
    CONSTRAINT rooms_debate_round_check CHECK (((debate_round >= 0) AND (debate_round <= 4))),
    CONSTRAINT rooms_method_check CHECK ((method = ANY (ARRAY['majority'::text, 'unanimity'::text, 'no_objections'::text]))),
    CONSTRAINT rooms_minutes_check CHECK ((((minutes >= 0) AND (minutes <= 30)) AND (((minutes * 60) + seconds) >= 1))),
    CONSTRAINT rooms_seconds_check CHECK (((seconds >= 0) AND (seconds <= 59))),
    CONSTRAINT rooms_theme_check CHECK ((theme = ANY (ARRAY['lilac'::text, 'mint'::text, 'peach'::text, 'sky'::text, 'rose'::text, 'sand'::text, 'slate'::text]))),
    CONSTRAINT rooms_voter_limit_check CHECK (((voter_limit >= 2) AND (voter_limit <= 10)))
);


ALTER TABLE ladno_student.rooms OWNER TO postgres;

--
-- Name: sessions; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.sessions (
    token text NOT NULL,
    user_id integer NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL
);


ALTER TABLE ladno_student.sessions OWNER TO postgres;

--
-- Name: users; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.users (
    id integer NOT NULL,
    name text NOT NULL,
    demo_login text,
    username text,
    password_hash text,
    login character varying(40),
    avatar jsonb DEFAULT '{"face": "smile", "color": "lilac", "accessory": "none"}'::jsonb NOT NULL,
    avatar_photo bytea
);


ALTER TABLE ladno_student.users OWNER TO postgres;

--
-- Name: users_id_seq; Type: SEQUENCE; Schema: ladno_student; Owner: postgres
--

CREATE SEQUENCE ladno_student.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE ladno_student.users_id_seq OWNER TO postgres;

--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: ladno_student; Owner: postgres
--

ALTER SEQUENCE ladno_student.users_id_seq OWNED BY ladno_student.users.id;


--
-- Name: votes; Type: TABLE; Schema: ladno_student; Owner: postgres
--

CREATE TABLE ladno_student.votes (
    member_id integer NOT NULL,
    option_id integer NOT NULL,
    supports boolean NOT NULL
);


ALTER TABLE ladno_student.votes OWNER TO postgres;

--
-- Name: members id; Type: DEFAULT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.members ALTER COLUMN id SET DEFAULT nextval('ladno_student.members_id_seq'::regclass);


--
-- Name: messages id; Type: DEFAULT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.messages ALTER COLUMN id SET DEFAULT nextval('ladno_student.messages_id_seq'::regclass);


--
-- Name: options id; Type: DEFAULT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.options ALTER COLUMN id SET DEFAULT nextval('ladno_student.options_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.users ALTER COLUMN id SET DEFAULT nextval('ladno_student.users_id_seq'::regclass);


--
-- Name: debate_arguments debate_arguments_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.debate_arguments
    ADD CONSTRAINT debate_arguments_pkey PRIMARY KEY (room_code, round_number, user_id);


--
-- Name: members members_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.members
    ADD CONSTRAINT members_pkey PRIMARY KEY (id);


--
-- Name: members members_room_code_user_id_key; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.members
    ADD CONSTRAINT members_room_code_user_id_key UNIQUE (room_code, user_id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: options options_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.options
    ADD CONSTRAINT options_pkey PRIMARY KEY (id);


--
-- Name: room_fortune room_fortune_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.room_fortune
    ADD CONSTRAINT room_fortune_pkey PRIMARY KEY (room_code);


--
-- Name: rooms rooms_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.rooms
    ADD CONSTRAINT rooms_pkey PRIMARY KEY (code);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (token);


--
-- Name: users users_demo_login_key; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.users
    ADD CONSTRAINT users_demo_login_key UNIQUE (demo_login);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: votes votes_pkey; Type: CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.votes
    ADD CONSTRAINT votes_pkey PRIMARY KEY (member_id, option_id);


--
-- Name: messages_room_id_idx; Type: INDEX; Schema: ladno_student; Owner: postgres
--

CREATE INDEX messages_room_id_idx ON ladno_student.messages USING btree (room_code, id);


--
-- Name: users_demo_login_unique; Type: INDEX; Schema: ladno_student; Owner: postgres
--

CREATE UNIQUE INDEX users_demo_login_unique ON ladno_student.users USING btree (demo_login);


--
-- Name: users_login_unique; Type: INDEX; Schema: ladno_student; Owner: postgres
--

CREATE UNIQUE INDEX users_login_unique ON ladno_student.users USING btree (login);


--
-- Name: users_username_unique; Type: INDEX; Schema: ladno_student; Owner: postgres
--

CREATE UNIQUE INDEX users_username_unique ON ladno_student.users USING btree (username);


--
-- Name: debate_arguments debate_arguments_room_code_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.debate_arguments
    ADD CONSTRAINT debate_arguments_room_code_fkey FOREIGN KEY (room_code) REFERENCES ladno_student.rooms(code) ON DELETE CASCADE;


--
-- Name: debate_arguments debate_arguments_user_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.debate_arguments
    ADD CONSTRAINT debate_arguments_user_id_fkey FOREIGN KEY (user_id) REFERENCES ladno_student.users(id);


--
-- Name: members members_room_code_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.members
    ADD CONSTRAINT members_room_code_fkey FOREIGN KEY (room_code) REFERENCES ladno_student.rooms(code);


--
-- Name: members members_user_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.members
    ADD CONSTRAINT members_user_id_fkey FOREIGN KEY (user_id) REFERENCES ladno_student.users(id);


--
-- Name: messages messages_room_code_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.messages
    ADD CONSTRAINT messages_room_code_fkey FOREIGN KEY (room_code) REFERENCES ladno_student.rooms(code) ON DELETE CASCADE;


--
-- Name: messages messages_user_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.messages
    ADD CONSTRAINT messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES ladno_student.users(id);


--
-- Name: options options_creator_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.options
    ADD CONSTRAINT options_creator_id_fkey FOREIGN KEY (creator_id) REFERENCES ladno_student.users(id);


--
-- Name: options options_room_code_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.options
    ADD CONSTRAINT options_room_code_fkey FOREIGN KEY (room_code) REFERENCES ladno_student.rooms(code);


--
-- Name: room_fortune room_fortune_option_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.room_fortune
    ADD CONSTRAINT room_fortune_option_id_fkey FOREIGN KEY (option_id) REFERENCES ladno_student.options(id);


--
-- Name: room_fortune room_fortune_room_code_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.room_fortune
    ADD CONSTRAINT room_fortune_room_code_fkey FOREIGN KEY (room_code) REFERENCES ladno_student.rooms(code) ON DELETE CASCADE;


--
-- Name: rooms rooms_owner_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.rooms
    ADD CONSTRAINT rooms_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES ladno_student.users(id);


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES ladno_student.users(id);


--
-- Name: votes votes_member_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.votes
    ADD CONSTRAINT votes_member_id_fkey FOREIGN KEY (member_id) REFERENCES ladno_student.members(id);


--
-- Name: votes votes_option_id_fkey; Type: FK CONSTRAINT; Schema: ladno_student; Owner: postgres
--

ALTER TABLE ONLY ladno_student.votes
    ADD CONSTRAINT votes_option_id_fkey FOREIGN KEY (option_id) REFERENCES ladno_student.options(id);


--
-- PostgreSQL database dump complete
--

\unrestrict GsWt7hClz4BCsa1EEWvJiGcTbzbENENLF816Kv3G9WIb1DZRvXM3jnTMfTmuSYO

