package AI;

public class EatFood extends Response {

	public EatFood() {
	}

	@Override
	public void respond() {
		if (doable()) {
			Food food = (Food) collidedWith();
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			ant.getAnt().increaseHealth(food.eat());
		}
	}

	@Override
	public boolean doable() {
		boolean doable = false;
		// Doable if the doer is a hungry ant and it collided with food
		if (doer().getType().equals(CollidableType.Ant)
				&& collidedWith().getType().equals(CollidableType.Food)) {
			AntDisplayableObject ant = ((AntDisplayableObject) doer());
			doable = ant.getAnt().isHungary();
		}
		return doable;
	}

	@Override
	public boolean anotherResponseAllowed() {
		return true;
	}

}
