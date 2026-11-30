package main

import (
	"context"
	"errors"
	"log"
	"os"
	"strings"
	"time"

	"example.com/trading-platform/backend/internal/config"
	"github.com/jackc/pgx/v5"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	if len(os.Args) != 3 || (os.Args[2] != "admin" && os.Args[2] != "user") {
		return errors.New("usage: account-role EMAIL admin|user")
	}
	url, err := config.DatabaseURL()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	db, err := pgx.Connect(ctx, url)
	if err != nil {
		return errors.New("database connection failed")
	}
	defer db.Close(ctx)
	tag, err := db.Exec(ctx, "UPDATE simulator.accounts SET role=$1,version=version+1 WHERE email=$2 AND deleted_at IS NULL",
		os.Args[2], strings.ToLower(strings.TrimSpace(os.Args[1])))
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errors.New("account does not exist")
	}
	log.Print("Account role updated")
	return nil
}
