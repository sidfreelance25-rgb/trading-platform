package main

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"time"

	"example.com/trading-platform/backend/internal/config"
	"example.com/trading-platform/backend/migrations"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	url, err := config.DatabaseURL()
	if err != nil {
		return err
	}
	db, err := sql.Open("pgx", url)
	if err != nil {
		return errors.New("invalid database configuration")
	}
	defer db.Close()

	locker, err := lock.NewPostgresSessionLocker()
	if err != nil {
		return err
	}
	provider, err := goose.NewProvider(
		goose.DialectPostgres, db, migrations.Files,
		goose.WithTableName("public.goose_db_version"),
		goose.WithSessionLocker(locker),
	)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	results, err := provider.Up(ctx)
	if err != nil {
		return err
	}
	log.Printf("Applied %d migrations", len(results))
	return nil
}
