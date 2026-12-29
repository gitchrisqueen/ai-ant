package AI;

public abstract class Response {

	private Collidable doer, collidedWith;

	protected Response instance(Collidable doer, Collidable collidedWith) {
		setDoer(doer);
		setCollidedWith(collidedWith);
		return this;
	}

	public Collidable doer() {
		return doer;
	}

	public Collidable collidedWith() {
		return collidedWith;
	}

	public void setDoer(Collidable doer) {
		this.doer = doer;
	}

	public void setCollidedWith(Collidable collidedWith) {
		this.collidedWith = collidedWith;
	}

	public abstract boolean doable();

	public abstract void respond();

	public abstract boolean anotherResponseAllowed();

	@Override
	public String toString() {
		return this.getClass().getSimpleName();
	}

}
